"""
Python Analytics Engine for Bug Tracker System
Implements Stage 02 (Data Preparation & Quality), Stage 04 (Pandas/NumPy Analysis),
and Stage 06 (Automated Insights & Findings) of the Roadmap.
"""

import os
import sqlite3
import pandas as pd
import numpy as np
from datetime import datetime

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, 'database', 'bug_tracker.db')

def get_db_connection():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def load_data(filter_product=None, filter_priority=None, filter_status=None, filter_team=None, filter_sla_breached=None, filter_time=None, filter_type=None):
    """Loads tickets and related user/team/category data into a comprehensive Pandas DataFrame."""
    conn = get_db_connection()
    query = """
    SELECT 
        t.*,
        u_creator.first_name || ' ' || u_creator.last_name AS creator_name,
        u_creator.email AS creator_email,
        u_creator.role AS creator_role,
        u_assignee.first_name || ' ' || u_assignee.last_name AS assignee_name,
        u_assignee.email AS assignee_email,
        u_assignee.job_title AS assignee_title,
        team.name AS team_name,
        cat.name AS category_name
    FROM tickets t
    LEFT JOIN users u_creator ON t.created_by_id = u_creator.id
    LEFT JOIN users u_assignee ON t.assigned_to_id = u_assignee.id
    LEFT JOIN teams team ON t.assigned_team_id = team.id
    LEFT JOIN categories cat ON t.category_id = cat.id
    WHERE 1=1
    """
    params = []
    if filter_product and filter_product != 'all':
        query += " AND t.product_or_service = ?"
        params.append(filter_product)

    if filter_priority and filter_priority != 'all':
        priorities = [p.strip().lower() for p in filter_priority.split(',') if p.strip()]
        if len(priorities) == 1:
            query += " AND t.priority = ?"
            params.append(priorities[0])
        elif len(priorities) > 1:
            placeholders = ','.join(['?'] * len(priorities))
            query += f" AND t.priority IN ({placeholders})"
            params.extend(priorities)

    if filter_status and filter_status != 'all':
        statuses = [s.strip().lower() for s in filter_status.split(',') if s.strip()]
        if len(statuses) == 1:
            query += " AND t.status = ?"
            params.append(statuses[0])
        elif len(statuses) > 1:
            placeholders = ','.join(['?'] * len(statuses))
            query += f" AND t.status IN ({placeholders})"
            params.extend(statuses)

    if filter_team and filter_team != 'all':
        query += " AND team.name = ?"
        params.append(filter_team)

    if filter_sla_breached and str(filter_sla_breached).lower() not in ('all', ''):
        if str(filter_sla_breached).lower() in ('1', 'true', 'yes', 'breached'):
            query += " AND t.sla_breached = 1"
        elif str(filter_sla_breached).lower() in ('0', 'false', 'no', 'compliant'):
            query += " AND t.sla_breached = 0"

    # Specific time filters
    if filter_time:
        ft = str(filter_time).lower()
        if ft in ('within_time', 'within', 'compliant'):
            query += " AND t.sla_breached = 0"
        elif ft in ('over_time', 'breached', 'overdue'):
            query += " AND t.sla_breached = 1"

    df = pd.read_sql_query(query, conn, params=params)
    conn.close()

    # Convert timestamps to datetime
    date_cols = ['created_at', 'updated_at', 'assigned_at', 'first_response_at', 
                 'resolved_at', 'closed_at', 'response_due_at', 'resolution_due_at']
    for col in date_cols:
        if col in df.columns:
            df[col] = pd.to_datetime(df[col], errors='coerce')

    # Calculate derived duration metrics (Hours)
    resolved_time = df['resolved_at'].fillna(df['closed_at'])
    df['resolution_hours'] = (resolved_time - df['created_at']).dt.total_seconds() / 3600.0
    df['first_response_hours'] = (df['first_response_at'] - df['created_at']).dt.total_seconds() / 3600.0

    # Map priority SLA target hours
    priority_target_map = {'urgent': 4.0, 'high': 8.0, 'medium': 24.0, 'low': 48.0}
    df['target_sla_hours'] = df['priority'].map(priority_target_map).fillna(24.0)

    # Format human-readable specific time display
    def format_time_info(row):
        res_hrs = row['resolution_hours']
        target_hrs = row['target_sla_hours']
        is_breached = bool(row['sla_breached'])
        
        if pd.notna(res_hrs) and res_hrs > 0:
            if res_hrs < 1.0:
                time_str = f"{int(res_hrs * 60)}m"
            elif res_hrs < 24.0:
                time_str = f"{res_hrs:.1f}h"
            else:
                time_str = f"{res_hrs:.1f}h ({res_hrs/24:.1f}d)"
                
            if not is_breached:
                return f"{time_str} • Within Time (Target {int(target_hrs)}h)"
            else:
                return f"{time_str} • Over Time (Target {int(target_hrs)}h)"
        else:
            if not is_breached:
                return f"Active • Within Time (Target {int(target_hrs)}h)"
            else:
                return f"Active • Overdue (Target {int(target_hrs)}h)"

    df['specific_time_display'] = df.apply(format_time_info, axis=1)
    df['within_time'] = (df['sla_breached'] == 0)

    # ITIL / Bug Classification: INC (Incidents) vs NOC (Number of Cases)
    # Technical & outage issues are INC; inquiries, requests, account & admin are general Cases (NOC)
    incident_cat_ids = {1, 2, 3, 4, 5, 8, 10, 11}
    df['ticket_type'] = df['category_id'].apply(lambda cid: 'INC' if cid in incident_cat_ids else 'NOC')
    df['type_label'] = df['ticket_type'].apply(lambda t: 'Incident (INC)' if t == 'INC' else 'Case (NOC)')

    # Filter by Case (NOC) vs Incident (INC) if specified
    if filter_type and str(filter_type).lower() not in ('all', ''):
        ft = str(filter_type).upper()
        if ft in ('INC', 'INCIDENT', 'INCIDENTS'):
            df = df[df['ticket_type'] == 'INC']
        elif ft in ('NOC', 'CASE', 'CASES'):
            df = df[df['ticket_type'] == 'NOC']

    # Secondary duration filters
    if filter_time:
        ft = str(filter_time).lower()
        if ft == 'under_4h':
            df = df[df['resolution_hours'] <= 4.0]
        elif ft == 'under_24h':
            df = df[df['resolution_hours'] <= 24.0]
        elif ft == 'under_48h':
            df = df[df['resolution_hours'] <= 48.0]
        elif ft == 'over_24h':
            df = df[df['resolution_hours'] > 24.0]

    return df

def calculate_kpis(df):
    """Calculates all key summary metrics following Roadmap KPI specifications."""
    total_bugs = len(df)
    if total_bugs == 0:
        return {
            'total_bugs': 0, 'open_bugs': 0, 'resolved_bugs': 0, 'closed_bugs': 0,
            'critical_bugs': 0, 'resolution_rate': 0.0, 'avg_resolution_hours': 0.0,
            'avg_resolution_days': 0.0, 'avg_first_response_hours': 0.0,
            'within_time_count': 0, 'within_time_rate': 0.0,
            'sla_breached_count': 0, 'sla_breached_rate': 0.0, 'avg_csat': 0.0
        }

    # Open / Pending bugs: open, in_progress, waiting_for_user, escalated
    pending_statuses = ['open', 'in_progress', 'waiting_for_user', 'escalated']
    open_bugs = int(df['status'].isin(pending_statuses).sum())
    resolved_bugs = int((df['status'] == 'resolved').sum())
    closed_bugs = int((df['status'] == 'closed').sum())
    completed_bugs = resolved_bugs + closed_bugs

    critical_bugs = int(df['priority'].isin(['urgent', 'high']).sum())
    resolution_rate = round((completed_bugs / total_bugs) * 100, 1) if total_bugs > 0 else 0.0

    # Resolution times
    resolved_df = df[df['resolution_hours'].notna() & (df['resolution_hours'] > 0)]
    avg_resolution_hours = round(float(resolved_df['resolution_hours'].mean()), 1) if len(resolved_df) > 0 else 0.0
    avg_resolution_days = round(avg_resolution_hours / 24.0, 2)

    # First response time
    resp_df = df[df['first_response_hours'].notna() & (df['first_response_hours'] >= 0)]
    avg_resp_hours = round(float(resp_df['first_response_hours'].mean()), 2) if len(resp_df) > 0 else 0.0

    # Within Time (SLA compliant) vs Breached
    within_time_count = int((df['sla_breached'] == 0).sum())
    within_time_rate = round((within_time_count / total_bugs) * 100, 1) if total_bugs > 0 else 0.0

    # SLA breaches
    sla_breached_count = int((df['sla_breached'] == 1).sum() if 'sla_breached' in df.columns else 0)
    sla_breached_rate = round((sla_breached_count / total_bugs) * 100, 1) if total_bugs > 0 else 0.0

    # CSAT Feedback
    conn = get_db_connection()
    fb_df = pd.read_sql_query("SELECT AVG(rating) as avg_rating, COUNT(*) as count FROM feedback", conn)
    avg_csat = round(float(fb_df['avg_rating'].iloc[0]), 2) if fb_df['avg_rating'].iloc[0] else 0.0
    conn.close()

    # NOC (Number of Cases) metrics
    noc_total = total_bugs
    noc_resolved = completed_bugs
    noc_active = open_bugs
    noc_rate = resolution_rate
    noc_cases_only = int((df['ticket_type'] == 'NOC').sum()) if 'ticket_type' in df.columns else 0

    # INC (Incidents) metrics
    if 'ticket_type' in df.columns:
        inc_df = df[df['ticket_type'] == 'INC']
    else:
        inc_df = df
    inc_total = len(inc_df)
    inc_resolved = int(inc_df['status'].isin(['resolved', 'closed']).sum()) if inc_total > 0 else 0
    inc_active = int(inc_df['status'].isin(pending_statuses).sum()) if inc_total > 0 else 0
    inc_critical = int(inc_df['priority'].isin(['urgent', 'high']).sum()) if inc_total > 0 else 0
    inc_within_time = int((inc_df['sla_breached'] == 0).sum()) if inc_total > 0 else 0
    inc_breached = int((inc_df['sla_breached'] == 1).sum()) if inc_total > 0 else 0
    inc_within_rate = round((inc_within_time / inc_total) * 100, 1) if inc_total > 0 else 0.0
    inc_rate = round((inc_resolved / inc_total) * 100, 1) if inc_total > 0 else 0.0

    return {
        'total_bugs': total_bugs,
        'open_bugs': open_bugs,
        'resolved_bugs': resolved_bugs,
        'closed_bugs': closed_bugs,
        'completed_bugs': completed_bugs,
        'critical_bugs': critical_bugs,
        'resolution_rate': resolution_rate,
        'avg_resolution_hours': avg_resolution_hours,
        'avg_resolution_days': avg_resolution_days,
        'avg_first_response_hours': avg_resp_hours,
        'within_time_count': within_time_count,
        'within_time_rate': within_time_rate,
        'sla_breached_count': sla_breached_count,
        'sla_breached_rate': sla_breached_rate,
        'avg_csat': avg_csat,
        
        # NOC & INC metrics for circular gauges
        'noc_total': noc_total,
        'noc_resolved': noc_resolved,
        'noc_active': noc_active,
        'noc_rate': noc_rate,
        'noc_cases_only': noc_cases_only,
        'inc_total': inc_total,
        'inc_resolved': inc_resolved,
        'inc_active': inc_active,
        'inc_critical': inc_critical,
        'inc_within_time': inc_within_time,
        'inc_breached': inc_breached,
        'inc_within_rate': inc_within_rate,
        'inc_rate': inc_rate
    }

def get_chart_data(df):
    """Generates structured chart data for Power BI-style dashboard visualizations."""
    # 1. Status Breakdown
    status_order = ['closed', 'resolved', 'in_progress', 'open', 'waiting_for_user', 'escalated']
    status_counts = df['status'].value_counts()
    status_data = {
        'labels': [s.replace('_', ' ').title() for s in status_order if s in status_counts],
        'counts': [int(status_counts.get(s, 0)) for s in status_order if s in status_counts],
        'colors': ['#00e59b', '#1e3a5f', '#38bdf8', '#a78bfa', '#fbbf24', '#f43f5e']
    }

    # 2. Priority Distribution
    priority_order = ['urgent', 'high', 'medium', 'low']
    priority_counts = df['priority'].value_counts()
    priority_data = {
        'labels': [p.capitalize() for p in priority_order],
        'counts': [int(priority_counts.get(p, 0)) for p in priority_order],
        'colors': ['#f43f5e', '#fbbf24', '#38bdf8', '#00e59b']
    }

    # 3. Monthly Inflow & Resolution Trends
    # Extract Month YYYY-MM
    df['created_month'] = df['created_at'].dt.to_period('M').astype(str)
    created_trend = df['created_month'].value_counts().sort_index()

    resolved_time = df['resolved_at'].fillna(df['closed_at'])
    df['resolved_month'] = resolved_time.dt.to_period('M').astype(str)
    resolved_trend = df[df['resolved_month'] != 'NaT']['resolved_month'].value_counts().sort_index()

    all_months = sorted(list(set(created_trend.index.tolist() + resolved_trend.index.tolist())))
    monthly_trend = {
        'labels': all_months,
        'reported': [int(created_trend.get(m, 0)) for m in all_months],
        'resolved': [int(resolved_trend.get(m, 0)) for m in all_months]
    }

    # 4. Product / Service Distribution (Top 7)
    prod_counts = df['product_or_service'].fillna('Unassigned').value_counts().head(7)
    product_data = {
        'labels': prod_counts.index.tolist(),
        'counts': [int(c) for c in prod_counts.values]
    }

    # 5. Bug Category Distribution
    cat_counts = df['category_name'].fillna('Uncategorized').value_counts().head(8)
    category_data = {
        'labels': cat_counts.index.tolist(),
        'counts': [int(c) for c in cat_counts.values]
    }

    # 6. Developer / Assignee Performance
    dev_grouped = df[df['assignee_name'].notna()].groupby('assignee_name').agg(
        total=('id', 'count'),
        resolved=('status', lambda s: s.isin(['resolved', 'closed']).sum()),
        avg_res_hrs=('resolution_hours', 'mean'),
        breaches=('sla_breached', 'sum')
    ).reset_index()
    dev_grouped['avg_res_hrs'] = dev_grouped['avg_res_hrs'].fillna(0).round(1)
    dev_grouped = dev_grouped.sort_values(by='total', ascending=False).head(10)

    developer_data = {
        'labels': dev_grouped['assignee_name'].tolist(),
        'total': dev_grouped['total'].tolist(),
        'resolved': dev_grouped['resolved'].tolist(),
        'avg_hours': dev_grouped['avg_res_hrs'].tolist(),
        'breaches': dev_grouped['breaches'].tolist()
    }

    # 7. SLA Breaches by Priority
    sla_by_pri = df.groupby('priority')['sla_breached'].agg(
        total='count',
        breached='sum'
    ).reindex(priority_order).fillna(0)
    sla_by_pri['breach_rate'] = ((sla_by_pri['breached'] / sla_by_pri['total']) * 100).round(1).fillna(0)

    sla_priority_data = {
        'labels': [p.capitalize() for p in priority_order],
        'breached': [int(x) for x in sla_by_pri['breached'].values],
        'compliant': [int(sla_by_pri['total'].iloc[i] - sla_by_pri['breached'].iloc[i]) for i in range(len(priority_order))],
        'breach_rate': [float(x) for x in sla_by_pri['breach_rate'].values]
    }

    # 8. Team Workload
    team_counts = df['team_name'].fillna('Unassigned').value_counts()
    team_data = {
        'labels': team_counts.index.tolist(),
        'counts': [int(c) for c in team_counts.values]
    }

    return {
        'status_data': status_data,
        'priority_data': priority_data,
        'monthly_trend': monthly_trend,
        'product_data': product_data,
        'category_data': category_data,
        'developer_data': developer_data,
        'sla_priority_data': sla_priority_data,
        'team_data': team_data
    }

def get_data_quality_report():
    """Implements Stage 02 Data Preparation and quality validation."""
    conn = get_db_connection()
    df = pd.read_sql_query("SELECT * FROM tickets", conn)
    users_df = pd.read_sql_query("SELECT * FROM users", conn)
    messages_df = pd.read_sql_query("SELECT * FROM messages", conn)
    conn.close()

    total_tickets = len(df)
    missing_assignee = int(df['assigned_to_id'].isna().sum())
    missing_team = int(df['assigned_team_id'].isna().sum())
    missing_category = int(df['category_id'].isna().sum())
    blank_descriptions = int((df['description'].str.strip() == '').sum())
    
    # Check duplicate ticket titles or numbers
    duplicate_numbers = int(df['ticket_number'].duplicated().sum())
    duplicate_subjects = int(df['subject'].duplicated().sum())

    # Date consistency check: resolved_at < created_at
    df['created_dt'] = pd.to_datetime(df['created_at'], errors='coerce')
    df['resolved_dt'] = pd.to_datetime(df['resolved_at'], errors='coerce')
    inconsistent_dates = int((df['resolved_dt'] < df['created_dt']).sum())

    # Calculate overall data hygiene score out of 100
    penalty = (missing_assignee * 1.5) + (duplicate_numbers * 5.0) + (inconsistent_dates * 5.0)
    hygiene_score = max(0, min(100, round(100 - (penalty / total_tickets * 100), 1)))

    columns_audit = []
    for col in df.columns:
        if col in ['created_dt', 'resolved_dt']:
            continue
        missing_count = int(df[col].isna().sum())
        missing_pct = round((missing_count / total_tickets) * 100, 1)
        dtype_str = str(df[col].dtype)
        columns_audit.append({
            'column_name': col,
            'data_type': dtype_str,
            'missing_count': missing_count,
            'missing_percent': missing_pct,
            'status': 'Clean' if missing_count == 0 else ('Review' if missing_pct < 30 else 'Optional')
        })

    return {
        'total_records': total_tickets,
        'users_count': len(users_df),
        'messages_count': len(messages_df),
        'missing_assignee': missing_assignee,
        'missing_team': missing_team,
        'missing_category': missing_category,
        'blank_descriptions': blank_descriptions,
        'duplicate_numbers': duplicate_numbers,
        'duplicate_subjects': duplicate_subjects,
        'inconsistent_dates': inconsistent_dates,
        'hygiene_score': hygiene_score,
        'columns_audit': columns_audit
    }

def get_insights_and_recommendations(df, kpis):
    """Stage 06: Report & Insights with automated findings, bottlenecks and recommendations."""
    findings = []
    bottlenecks = []
    recommendations = []

    # 1. SLA Breach Insights
    sla_pct = kpis['sla_breached_rate']
    if sla_pct > 25:
        findings.append(f"High SLA Breach Rate: {sla_pct}% of reported tickets breached their resolution SLA window ({kpis['sla_breached_count']} of {kpis['total_bugs']} tickets).")
        bottlenecks.append("Urgent & High severity tickets experience assignment-to-triage delay before technical investigation commences.")
    else:
        findings.append(f"Healthy SLA compliance: {100 - sla_pct}% of issues resolved within target SLA windows.")

    # 2. Top impacted products
    prod_counts = df['product_or_service'].value_counts()
    top_prod = prod_counts.index[0] if len(prod_counts) > 0 else "None"
    top_prod_count = prod_counts.iloc[0] if len(prod_counts) > 0 else 0
    top_prod_pct = round((top_prod_count / len(df)) * 100, 1)
    findings.append(f"Primary Defect Area: '{top_prod}' accounts for {top_prod_pct}% ({top_prod_count} issues) of all logged defects, primarily in gateway routing and analytics export.")

    # 3. Recurring issues
    if 'subject' in df.columns:
        context_window_bugs = df['subject'].str.contains('context window|dimension mismatch|timeout', case=False, na=False).sum()
        if context_window_bugs > 0:
            bottlenecks.append(f"Vector Database & LLM Context Limits: {context_window_bugs} tickets involve pgvector dimension mismatches, context window overflow, or reranker timeouts.")

        export_crashes = df['subject'].str.contains('exporting xlsx|exporting docx|crashes', case=False, na=False).sum()
        if export_crashes > 0:
            bottlenecks.append(f"Frontend Client Crashes: {export_crashes} reports identify unhandled exceptions during XLSX and DOCX report generation.")

    # 4. Open critical issues
    open_critical = df[(df['status'].isin(['open', 'in_progress', 'escalated'])) & (df['priority'].isin(['urgent', 'high']))]
    if len(open_critical) > 0:
        bottlenecks.append(f"{len(open_critical)} High/Urgent priority tickets remain in active/unresolved status, including batch embedding bottlenecks (#48) and CUDA OOM failures (#42).")

    # 5. Actionable Recommendations
    recommendations.append("Implement automated payload schema validation at API Gateway to catch dimension mismatches before hitting pgvector storage.")
    recommendations.append("Add client-side pagination and memory streaming for XLSX/DOCX document export in Analytics Console to prevent unhandled UI freezes.")
    recommendations.append("Automate ticket routing and alert escalation for P1/Urgent issues so first response is delivered within 30 minutes.")
    recommendations.append("Expand batch embedding worker GPU memory allocation or implement chunking with exponential backoff on H100 clusters.")
    recommendations.append("Introduce automated regression testing suite for SSO Azure AD redirect flow prior to weekly deployment cycles.")

    return {
        'findings': findings,
        'bottlenecks': bottlenecks,
        'recommendations': recommendations
    }

if __name__ == '__main__':
    df = load_data()
    kpis = calculate_kpis(df)
    print("Calculated KPIs:")
    for k, v in kpis.items():
        print(f"  {k}: {v}")
    
    dq = get_data_quality_report()
    print(f"\nData Hygiene Score: {dq['hygiene_score']}%")
    print(f"Total Columns Audited: {len(dq['columns_audit'])}")

    insights = get_insights_and_recommendations(df, kpis)
    print("\nKey Findings:")
    for f in insights['findings']:
        print(f"  - {f}")



def compute_custom_chart(df, x_axis='product_or_service', y_axis='count', chart_type='bar'):
    """Dynamically aggregates dataset across any user-specified X and Y axes."""
    if df is None or len(df) == 0:
        return {
            'x_axis': x_axis, 'x_label': x_axis,
            'y_axis': y_axis, 'y_label': y_axis,
            'chart_type': chart_type,
            'labels': [], 'values': [], 'colors': []
        }

    x_map = {
        'product': 'product_or_service',
        'product_or_service': 'product_or_service',
        'products': 'product_or_service',
        'service': 'product_or_service',
        'services': 'product_or_service',
        'priority': 'priority',
        'priorities': 'priority',
        'severity': 'priority',
        'status': 'status',
        'statuses': 'status',
        'state': 'status',
        'team': 'team_name',
        'team_name': 'team_name',
        'teams': 'team_name',
        'squad': 'team_name',
        'squads': 'team_name',
        'assignee': 'assignee_name',
        'assignee_name': 'assignee_name',
        'assignees': 'assignee_name',
        'developer': 'assignee_name',
        'developers': 'assignee_name',
        'agent': 'assignee_name',
        'module': 'affected_module',
        'affected_module': 'affected_module',
        'modules': 'affected_module',
        'type': 'ticket_type',
        'ticket_type': 'ticket_type',
        'sla': 'within_time',
        'noc': 'ticket_type',
        'inc': 'ticket_type',
        'sla_timing': 'within_time',
        'within_time': 'within_time',
        'timing': 'within_time',
        'time': 'within_time',
        'channel': 'channel',
        'channels': 'channel',
        'source': 'channel',
        'month': 'created_at',
        'date': 'created_at',
        'category': 'category_name',
        'category_name': 'category_name'
    }

    raw_x = str(x_axis).lower().strip().replace(' ', '_')
    actual_x = x_map.get(raw_x, 'product_or_service')
    if actual_x not in df.columns and actual_x != 'created_at':
        actual_x = 'product_or_service'

    sub_df = df.copy()
    if actual_x == 'created_at' or raw_x in ['month', 'date']:
        sub_df['created_month'] = pd.to_datetime(sub_df['created_at']).dt.strftime('%b %Y')
        actual_x = 'created_month'
    elif actual_x == 'within_time':
        sub_df['within_time_str'] = sub_df['within_time'].apply(lambda v: 'Within Time' if v else 'Over Time')
        actual_x = 'within_time_str'

    sub_df[actual_x] = sub_df[actual_x].fillna('Unassigned').astype(str)

    y_norm = str(y_axis).lower().strip().replace(' ', '_')
    if any(k in y_norm for k in ['resolution', 'hour', 'duration', 'speed', 'res_time', 'time_to_resolve']):
        grouped = sub_df.groupby(actual_x)['resolution_hours'].mean().round(1)
        y_label = 'Avg Resolution Hours (h)'
    elif any(k in y_norm for k in ['breach', 'sla_breach', 'over']):
        grouped = sub_df.groupby(actual_x)['sla_breached'].sum()
        y_label = 'SLA Breaches Count'
    elif any(k in y_norm for k in ['within', 'on_time', 'compliant']):
        grouped = sub_df[sub_df['sla_breached'] == 0].groupby(actual_x).size()
        y_label = 'Within SLA Target Count'
    elif any(k in y_norm for k in ['open', 'active', 'pending', 'backlog']):
        pending = ['open', 'in_progress', 'waiting_for_user', 'escalated']
        grouped = sub_df[sub_df['status'].isin(pending)].groupby(actual_x).size()
        y_label = 'Open / Active Bugs'
    elif any(k in y_norm for k in ['close', 'resolved', 'fixed', 'done']):
        closed = ['closed', 'resolved']
        grouped = sub_df[sub_df['status'].isin(closed)].groupby(actual_x).size()
        y_label = 'Resolved / Closed Bugs'
    elif any(k in y_norm for k in ['response', 'first_response']):
        grouped = sub_df.groupby(actual_x)['first_response_hours'].mean().round(1)
        y_label = 'Avg First Response Hours (h)'
    else:
        grouped = sub_df.groupby(actual_x).size()
        y_label = 'Total Bug Count'

    grouped = grouped.sort_values(ascending=False).head(12)
    labels = [str(k) for k in grouped.index.tolist()]
    values = [float(v) for v in grouped.values.tolist()]

    palette = ['#00e59b', '#1e3a5f', '#38bdf8', '#a78bfa', '#fbbf24', '#f43f5e', '#2dd4bf', '#818cf8', '#cbd5e1']
    colors = [palette[i % len(palette)] for i in range(len(labels))]

    label_map = {
        'product_or_service': 'Product / Service',
        'priority': 'Priority',
        'status': 'Status',
        'team_name': 'Squad / Team',
        'assignee_name': 'Assignee / Developer',
        'affected_module': 'Affected Module',
        'ticket_type': 'Ticket Type (NOC/INC)',
        'within_time_str': 'SLA Timing (Within/Over)',
        'channel': 'Reporting Channel',
        'created_month': 'Month',
        'category_name': 'Category'
    }

    display_x = label_map.get(actual_x, actual_x.replace('_', ' ').title())

    return {
        'x_axis': actual_x,
        'x_label': display_x,
        'y_axis': y_norm,
        'y_label': y_label,
        'chart_type': chart_type,
        'labels': labels,
        'values': values,
        'colors': colors
    }
