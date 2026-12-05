"""
Bug Tracker System - Flask Web Application
End-to-end bug tracking and analytics platform implementing all 6 stages of the roadmap.
"""

import os
import sqlite3
import json
from datetime import datetime
from io import BytesIO, StringIO
from flask import Flask, render_template, request, jsonify, send_file, Response, redirect
import pandas as pd
import numpy as np

from analytics_engine import (
    load_data, calculate_kpis, get_chart_data, 
    get_data_quality_report, get_insights_and_recommendations,
    get_db_connection, DB_PATH, compute_custom_chart
)
from data_ingestion import ingest_file, reset_to_default, get_active_dataset_state

app = Flask(__name__)
app.config['SECRET_KEY'] = 'bug-tracker-system-secret-key-2026'
app.config['TEMPLATES_AUTO_RELOAD'] = True

@app.route('/')
def index():
    return render_template('dashboard.html', active_tab='dashboard')

@app.route('/upload')
def upload_page():
    return render_template('upload.html')

@app.route('/dashboard')
@app.route('/dashboard/<tab_name>')
def dashboard_page(tab_name=None):
    tab = tab_name or request.args.get('tab', 'dashboard')
    return render_template('dashboard.html', active_tab=tab)

@app.route('/tracker')
@app.route('/bugs')
def tracker_page():
    return render_template('dashboard.html', active_tab='tracker')

@app.route('/chatbot')
def chatbot_page():
    return redirect('/dashboard')

@app.route('/visualization')
def visualization_page():
    return render_template('dashboard.html', active_tab='visualization')

@app.route('/download-zip')
@app.route('/download')
def download_project_zip():
    zip_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'static', 'bug_tracker_system_updated.zip')
    if not os.path.exists(zip_path):
        zip_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'bug_tracker_system_updated.zip')
    return send_file(zip_path, as_attachment=True, download_name='bug_tracker_system_updated.zip', mimetype='application/zip')

@app.route('/excel')
def excel_page():
    return render_template('dashboard.html', active_tab='excel')

@app.route('/data-quality')
def data_quality_page():
    return render_template('dashboard.html', active_tab='data-quality')

@app.route('/database-view')
def database_view_page():
    return render_template('dashboard.html', active_tab='database')

@app.route('/roadmap')
def roadmap_page():
    return render_template('dashboard.html', active_tab='roadmap')

@app.route('/insights')
def insights_page():
    return render_template('dashboard.html', active_tab='insights')

@app.route('/report')
def project_report():
    df = load_data()
    kpis = calculate_kpis(df)
    charts = get_chart_data(df)
    dq = get_data_quality_report()
    insights = get_insights_and_recommendations(df, kpis)
    return render_template('report.html', kpis=kpis, charts=charts, dq=dq, insights=insights)

@app.route('/api/metadata')
def get_metadata():
    """Returns dropdown options for slicers and bug logging modal."""
    conn = get_db_connection()
    users = conn.execute("SELECT id, first_name || ' ' || last_name AS name, role, job_title, department FROM users WHERE is_active = 1 ORDER BY first_name").fetchall()
    teams = conn.execute("SELECT id, name, description FROM teams WHERE is_active = 1 ORDER BY name").fetchall()
    categories = conn.execute("SELECT id, name, description, default_priority FROM categories ORDER BY name").fetchall()
    products = conn.execute("SELECT DISTINCT product_or_service FROM tickets WHERE product_or_service IS NOT NULL ORDER BY product_or_service").fetchall()
    sla_policies = conn.execute("SELECT * FROM sla_policies ORDER BY id").fetchall()
    conn.close()

    return jsonify({
        'users': [dict(u) for u in users],
        'teams': [dict(t) for t in teams],
        'categories': [dict(c) for c in categories],
        'products': [p['product_or_service'] for p in products],
        'sla_policies': [dict(s) for s in sla_policies]
    })

@app.route('/api/upload', methods=['POST'])
def api_upload_dataset():
    """Ingests uploaded Excel or CSV dataset and updates active dashboard database."""
    if 'file' not in request.files:
        return jsonify({'error': 'No file uploaded'}), 400
    file = request.files['file']
    if not file or file.filename == '':
        return jsonify({'error': 'No file selected'}), 400

    try:
        state = ingest_file(file, file.filename)
        return jsonify({
            'success': True,
            'message': f"Successfully ingested {state['records_count']} records from {file.filename}",
            'state': state
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/dataset/reset', methods=['POST'])
def api_reset_dataset():
    """Restores the initial internship reference dataset (50 bugs, 10 relational tables)."""
    try:
        state = reset_to_default()
        return jsonify({
            'success': True,
            'message': 'Restored original internship dataset (50 tickets, 10 tables)',
            'state': state
        })
    except Exception as e:
        return jsonify({'error': str(e)}), 500

@app.route('/api/dataset/status')
def api_dataset_status():
    """Returns currently active dataset status and record counts."""
    state = get_active_dataset_state()
    return jsonify(state)

@app.route('/api/kpis')
def api_kpis():
    product = request.args.get('product')
    priority = request.args.get('priority')
    status = request.args.get('status')
    team = request.args.get('team')
    sla_breached = request.args.get('sla_breached')
    timing = request.args.get('time')
    ticket_type = request.args.get('type')

    df = load_data(product, priority, status, team, sla_breached, timing, ticket_type)
    kpis = calculate_kpis(df)
    return jsonify(kpis)

@app.route('/api/charts')
def api_charts():
    product = request.args.get('product')
    priority = request.args.get('priority')
    status = request.args.get('status')
    team = request.args.get('team')
    sla_breached = request.args.get('sla_breached')
    timing = request.args.get('time')
    ticket_type = request.args.get('type')

    df = load_data(product, priority, status, team, sla_breached, timing, ticket_type)
    charts = get_chart_data(df)
    return jsonify(charts)

@app.route('/api/custom-chart')
def api_custom_chart():
    x_axis = request.args.get('x_axis', 'product_or_service')
    y_axis = request.args.get('y_axis', 'count')
    chart_type = request.args.get('chart_type', 'bar')

    product = request.args.get('product')
    priority = request.args.get('priority')
    status = request.args.get('status')
    team = request.args.get('team')
    sla_breached = request.args.get('sla_breached')
    timing = request.args.get('time')
    ticket_type = request.args.get('type')

    df = load_data(product, priority, status, team, sla_breached, timing, ticket_type)
    chart_data = compute_custom_chart(df, x_axis, y_axis, chart_type)
    return jsonify(chart_data)

@app.route('/api/tickets')
def api_tickets():
    product = request.args.get('product')
    priority = request.args.get('priority')
    status = request.args.get('status')
    team = request.args.get('team')
    sla_breached = request.args.get('sla_breached')
    timing = request.args.get('time')
    ticket_type = request.args.get('type')
    search = request.args.get('search', '').lower()

    df = load_data(product, priority, status, team, sla_breached, timing, ticket_type)
    
    if search:
        mask = (
            df['ticket_number'].str.lower().str.contains(search, na=False) |
            df['subject'].str.lower().str.contains(search, na=False) |
            df['description'].str.lower().str.contains(search, na=False) |
            df['product_or_service'].str.lower().str.contains(search, na=False) |
            df['assignee_name'].str.lower().str.contains(search, na=False)
        )
        df = df[mask]

    # Convert timestamps to formatted string
    records = []
    for _, row in df.iterrows():
        rec = row.to_dict()
        for k, v in rec.items():
            if isinstance(v, pd.Timestamp):
                rec[k] = v.strftime('%Y-%m-%d %H:%M') if not pd.isna(v) else None
            elif pd.isna(v):
                rec[k] = None
        records.append(rec)

    return jsonify(records)

@app.route('/api/tickets/<int:ticket_id>')
def api_ticket_detail(ticket_id):
    conn = get_db_connection()
    ticket = conn.execute("""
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
        WHERE t.id = ?
    """, (ticket_id,)).fetchone()

    if not ticket:
        conn.close()
        return jsonify({'error': 'Ticket not found'}), 404

    messages = conn.execute("""
        SELECT 
            m.*,
            u.first_name || ' ' || u.last_name AS sender_name,
            u.role AS sender_role
        FROM messages m
        LEFT JOIN users u ON m.sender_id = u.id
        WHERE m.ticket_id = ?
        ORDER BY m.created_at ASC
    """, (ticket_id,)).fetchall()

    history = conn.execute("""
        SELECT 
            h.*,
            u.first_name || ' ' || u.last_name AS actor_name
        FROM ticket_history h
        LEFT JOIN users u ON h.actor_id = u.id
        WHERE h.ticket_id = ?
        ORDER BY h.created_at DESC
    """, (ticket_id,)).fetchall()

    attachments = conn.execute("""
        SELECT a.*, u.first_name || ' ' || u.last_name AS uploader_name
        FROM attachments a
        LEFT JOIN users u ON a.uploaded_by_id = u.id
        WHERE a.ticket_id = ?
        ORDER BY a.created_at DESC
    """, (ticket_id,)).fetchall()

    feedback = conn.execute("""
        SELECT f.*, u.first_name || ' ' || u.last_name AS reviewer_name
        FROM feedback f
        LEFT JOIN users u ON f.submitted_by_id = u.id
        WHERE f.ticket_id = ?
    """, (ticket_id,)).fetchone()

    ticket_data = dict(ticket)
    # Compute specific time display for detail drawer
    created_at = pd.to_datetime(ticket['created_at']) if ticket['created_at'] else None
    resolved_at = pd.to_datetime(ticket['resolved_at']) if ticket['resolved_at'] else (pd.to_datetime(ticket['closed_at']) if ticket['closed_at'] else None)
    target_hours = {'urgent': 4.0, 'high': 8.0, 'medium': 24.0, 'low': 48.0}.get(ticket['priority'], 24.0)
    is_breached = bool(ticket['sla_breached'])
    if created_at and resolved_at:
        res_hrs = (resolved_at - created_at).total_seconds() / 3600.0
        if res_hrs < 1.0:
            time_str = f"{int(res_hrs * 60)}m"
        elif res_hrs < 24.0:
            time_str = f"{res_hrs:.1f}h"
        else:
            time_str = f"{res_hrs:.1f}h ({res_hrs/24:.1f}d)"
        ticket_data['specific_time_display'] = f"{time_str} • {'Over Time' if is_breached else 'Within Time'} (Target {int(target_hours)}h)"
        ticket_data['resolution_hours'] = round(res_hrs, 1)
    else:
        ticket_data['specific_time_display'] = f"Active • {'Overdue' if is_breached else 'Within Time'} (Target {int(target_hours)}h)"
        ticket_data['resolution_hours'] = None
    ticket_data['target_sla_hours'] = target_hours
    incident_cat_ids = {1, 2, 3, 4, 5, 8, 10, 11}
    ticket_data['ticket_type'] = 'INC' if ticket['category_id'] in incident_cat_ids else 'NOC'
    ticket_data['type_label'] = 'Incident (INC)' if ticket_data['ticket_type'] == 'INC' else 'Case (NOC)'

    conn.close()

    return jsonify({
        'ticket': ticket_data,
        'messages': [dict(m) for m in messages],
        'history': [dict(h) for h in history],
        'attachments': [dict(a) for a in attachments],
        'feedback': dict(feedback) if feedback else None
    })

@app.route('/api/tickets', methods=['POST'])
def api_create_ticket():
    data = request.json
    now = datetime.now().strftime('%Y-%m-%d %H:%M:%S')

    conn = get_db_connection()
    cursor = conn.cursor()

    # Generate sequential ticket number
    count = cursor.execute("SELECT COUNT(*) FROM tickets").fetchone()[0] + 1
    ticket_num = f"AIS-2026-{count:05d}"

    # Calculate SLA due dates based on priority
    priority = data.get('priority', 'medium').lower()
    sla_row = cursor.execute("SELECT response_target_hours, resolution_target_hours FROM sla_policies WHERE priority = ?", (priority,)).fetchone()
    
    resp_hours = sla_row['response_target_hours'] if sla_row else 4
    res_hours = sla_row['resolution_target_hours'] if sla_row else 24

    resp_due = pd.to_datetime(now) + pd.Timedelta(hours=resp_hours)
    res_due = pd.to_datetime(now) + pd.Timedelta(hours=res_hours)

    cursor.execute("""
        INSERT INTO tickets (
            ticket_number, created_by_id, assigned_to_id, assigned_team_id,
            subject, description, category_id, subcategory, priority, status,
            product_or_service, affected_module, impact, channel, is_internal,
            created_at, updated_at, assigned_at, response_due_at, resolution_due_at,
            sla_breached, ai_suggested_category, ai_suggested_priority, ai_confidence_score
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        ticket_num,
        data.get('created_by_id', 2),  # Default user
        data.get('assigned_to_id'),
        data.get('assigned_team_id'),
        data.get('subject'),
        data.get('description'),
        data.get('category_id'),
        data.get('subcategory', 'General'),
        priority,
        data.get('status', 'open'),
        data.get('product_or_service', 'General AI Platform'),
        data.get('affected_module', 'Core'),
        data.get('impact', 'Moderate'),
        data.get('channel', 'web_app'),
        1 if data.get('is_internal') else 0,
        now, now,
        now if data.get('assigned_to_id') else None,
        resp_due.strftime('%Y-%m-%d %H:%M:%S'),
        res_due.strftime('%Y-%m-%d %H:%M:%S'),
        0,
        data.get('ai_suggested_category', 'Technical Support'),
        data.get('ai_suggested_priority', priority),
        float(data.get('ai_confidence_score', 0.88))
    ))

    new_id = cursor.lastrowid

    # Add audit log
    cursor.execute("""
        INSERT INTO ticket_history (ticket_id, actor_id, action, created_at, metadata)
        VALUES (?, ?, 'Created Ticket', ?, ?)
    """, (new_id, data.get('created_by_id', 2), now, json.dumps({'ticket_number': ticket_num})))

    conn.commit()
    conn.close()

    return jsonify({'success': True, 'id': new_id, 'ticket_number': ticket_num}), 201

@app.route('/api/tickets/<int:ticket_id>/status', methods=['PUT'])
def api_update_status(ticket_id):
    data = request.json
    new_status = data.get('status')
    resolution_summary = data.get('resolution_summary', '')
    now = datetime.now().strftime('%Y-%m-%d %H:%M:%S')

    conn = get_db_connection()
    cursor = conn.cursor()

    current = cursor.execute("SELECT status, created_at, resolution_due_at, sla_breached FROM tickets WHERE id = ?", (ticket_id,)).fetchone()
    if not current:
        conn.close()
        return jsonify({'error': 'Not found'}), 404

    old_status = current['status']
    is_breached = current['sla_breached']
    
    # Check if SLA breached upon resolution
    resolved_at = None
    closed_at = None
    if new_status == 'resolved':
        resolved_at = now
        if current['resolution_due_at'] and now > current['resolution_due_at']:
            is_breached = 1
    elif new_status == 'closed':
        closed_at = now
        if current['resolution_due_at'] and now > current['resolution_due_at']:
            is_breached = 1

    update_fields = ["status = ?", "updated_at = ?", "sla_breached = ?"]
    params = [new_status, now, is_breached]

    if resolved_at:
        update_fields.append("resolved_at = ?")
        params.append(resolved_at)
    if closed_at:
        update_fields.append("closed_at = ?")
        params.append(closed_at)
    if resolution_summary:
        update_fields.append("resolution_summary = ?")
        params.append(resolution_summary)

    params.append(ticket_id)
    cursor.execute(f"UPDATE tickets SET {', '.join(update_fields)} WHERE id = ?", params)

    # Audit history
    cursor.execute("""
        INSERT INTO ticket_history (ticket_id, actor_id, action, field_changed, old_value, new_value, created_at)
        VALUES (?, 2, 'Status Changed', 'status', ?, ?, ?)
    """, (ticket_id, old_status, new_status, now))

    conn.commit()
    conn.close()

    return jsonify({'success': True, 'status': new_status, 'sla_breached': bool(is_breached)})

@app.route('/api/tickets/<int:ticket_id>/assign', methods=['PUT'])
def api_assign_ticket(ticket_id):
    data = request.json
    assignee_id = data.get('assigned_to_id')
    now = datetime.now().strftime('%Y-%m-%d %H:%M:%S')

    conn = get_db_connection()
    cursor = conn.cursor()

    cursor.execute("""
        UPDATE tickets SET assigned_to_id = ?, assigned_at = ?, updated_at = ?
        WHERE id = ?
    """, (assignee_id, now, now, ticket_id))

    cursor.execute("""
        INSERT INTO ticket_history (ticket_id, actor_id, action, field_changed, new_value, created_at)
        VALUES (?, 2, 'Assigned Ticket', 'assigned_to', ?, ?)
    """, (ticket_id, str(assignee_id), now))

    conn.commit()
    conn.close()

    return jsonify({'success': True})

@app.route('/api/tickets/<int:ticket_id>', methods=['DELETE'])
@app.route('/api/tickets/<int:ticket_id>/delete', methods=['POST', 'DELETE'])
def api_delete_ticket(ticket_id):
    conn = get_db_connection()
    ticket = conn.execute("SELECT ticket_number FROM tickets WHERE id = ?", (ticket_id,)).fetchone()
    if not ticket:
        conn.close()
        return jsonify({'error': 'Ticket not found'}), 404
    
    ticket_num = ticket['ticket_number']
    
    conn.execute("DELETE FROM messages WHERE ticket_id = ?", (ticket_id,))
    conn.execute("DELETE FROM ticket_history WHERE ticket_id = ?", (ticket_id,))
    conn.execute("DELETE FROM attachments WHERE ticket_id = ?", (ticket_id,))
    conn.execute("DELETE FROM feedback WHERE ticket_id = ?", (ticket_id,))
    conn.execute("DELETE FROM notifications WHERE ticket_id = ?", (ticket_id,))
    conn.execute("DELETE FROM tickets WHERE id = ?", (ticket_id,))
    conn.commit()
    conn.close()
    
    return jsonify({'success': True, 'message': f'Bug {ticket_num} deleted successfully', 'id': ticket_id, 'ticket_number': ticket_num})

@app.route('/api/tickets/<int:ticket_id>/messages', methods=['POST'])
def api_add_message(ticket_id):
    data = request.json
    now = datetime.now().strftime('%Y-%m-%d %H:%M:%S')

    conn = get_db_connection()
    cursor = conn.cursor()

    cursor.execute("""
        INSERT INTO messages (ticket_id, sender_id, message, is_internal_note, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
    """, (
        ticket_id,
        data.get('sender_id', 2),
        data.get('message'),
        1 if data.get('is_internal_note') else 0,
        now, now
    ))

    # Update ticket updated_at and first_response_at if unset
    ticket = cursor.execute("SELECT first_response_at FROM tickets WHERE id = ?", (ticket_id,)).fetchone()
    if ticket and not ticket['first_response_at']:
        cursor.execute("UPDATE tickets SET first_response_at = ?, updated_at = ? WHERE id = ?", (now, now, ticket_id))
    else:
        cursor.execute("UPDATE tickets SET updated_at = ? WHERE id = ?", (now, ticket_id))

    conn.commit()
    conn.close()

    return jsonify({'success': True, 'created_at': now})

@app.route('/api/data-quality')
def api_data_quality():
    dq = get_data_quality_report()
    return jsonify(dq)

@app.route('/api/insights')
def api_insights():
    df = load_data()
    kpis = calculate_kpis(df)
    insights = get_insights_and_recommendations(df, kpis)
    return jsonify(insights)

@app.route('/api/chat', methods=['POST'])
def api_chat():
    """AI SAMRAT Assistant endpoint that analyzes the ingested dataset and answers user queries."""
    data = request.json or {}
    user_msg = (data.get('message') or data.get('query') or '').strip().lower()
    now_time = datetime.now().strftime('%H:%M')

    if not user_msg:
        return jsonify({
            'response': "Hello! I am your AI SAMRAT Intelligent Assistant. How can I help you analyze your uploaded bug and incident records?",
            'timestamp': now_time
        })

    try:
        df = load_data()
        kpis = calculate_kpis(df)
        total = kpis.get('total_bugs', len(df))
        noc_cnt = kpis.get('noc_total', total)
        inc_cnt = kpis.get('inc_total', 0)
        open_cnt = kpis.get('open_bugs', 0)
        crit_cnt = kpis.get('critical_bugs', 0)
        within_cnt = kpis.get('within_time_count', 0)
        breached_cnt = kpis.get('sla_breached_count', 0)
        res_rate = kpis.get('resolution_rate', 0)

        # Check user intent
        if any(w in user_msg for w in ['summary', 'overview', 'dataset', 'stats', 'uploaded', 'tell me', 'how many', 'total']):
            reply = (
                f"**Dataset Analysis Summary:**\n"
                f"• **Total Records Ingested:** {total}\n"
                f"• **Cases (NOC):** {noc_cnt}\n"
                f"• **Incidents (INC):** {inc_cnt}\n"
                f"• **Active Backlog:** {open_cnt} tickets\n"
                f"• **Critical & High Issues (P1/P2):** {crit_cnt}\n"
                f"• **Handled Within SLA Time:** {within_cnt} ({kpis.get('within_time_rate', 0)}%)\n"
                f"• **SLA Breaches (Over Time):** {breached_cnt}\n"
                f"• **Resolution Rate:** {res_rate}%\n\n"
                f"You can explore ticket details in **Bug Report**, deep-dive charts in **Visualization**, or inspect raw rows in **Excel**."
            )
        elif any(w in user_msg for w in ['noc', 'inc', 'difference', 'case', 'incident']):
            reply = (
                f"**Cases (NOC) vs Incidents (INC) Breakdown:**\n"
                f"• **Number of Cases (NOC):** {noc_cnt} total cases, with {kpis.get('noc_resolved', 0)} resolved ({kpis.get('noc_rate', 0)}%).\n"
                f"• **Incidents (INC):** {inc_cnt} technical defects/outages, with {kpis.get('inc_within_time', 0)} handled within target time ({kpis.get('inc_within_rate', 0)}%).\n\n"
                f"Cases encompass platform and user-reported issues, while Incidents represent critical system defects requiring engineering squad triage."
            )
        elif any(w in user_msg for w in ['breach', 'over time', 'sla', 'violation', 'late', 'delay']):
            breached_df = df[df['sla_breached'] == 1]
            sample_breaches = breached_df.head(4)[['ticket_number', 'subject', 'priority', 'product_or_service']].to_dict('records') if not breached_df.empty else []
            breach_list = "\n".join([f"• **{b['ticket_number']}** ({b['priority'].upper()}): {b['subject']} [{b.get('product_or_service','Platform')}]" for b in sample_breaches])
            reply = (
                f"**SLA Breach Analysis:**\n"
                f"A total of **{breached_cnt}** tickets ({kpis.get('sla_breached_rate', 0)}%) have exceeded target SLA resolution windows.\n\n"
                f"**Sample Breached Tickets:**\n{breach_list}\n\n"
                f"Navigate to the **Bug Report** tab to review all breached items."
            )
        elif any(w in user_msg for w in ['critical', 'urgent', 'p1', 'p2', 'severe', 'severity']):
            crit_df = df[df['priority'].isin(['urgent', 'high'])]
            sample_crit = crit_df.head(4)[['ticket_number', 'subject', 'status', 'priority']].to_dict('records') if not crit_df.empty else []
            crit_list = "\n".join([f"• **{c['ticket_number']}** ({c['priority'].upper()}): {c['subject']} — *Status: {c['status'].replace('_', ' ').title()}*" for c in sample_crit])
            reply = (
                f"**Critical & High Priority Issues:**\n"
                f"There are **{crit_cnt}** high-severity issues recorded.\n\n"
                f"**Top Critical Items:**\n{crit_list}\n\n"
                f"Immediate attention recommended by assigned squad leads."
            )
        elif any(w in user_msg for w in ['team', 'squad', 'workload', 'developer', 'assignee']):
            col = 'team_name' if 'team_name' in df.columns else 'affected_module'
            counts = df[col].value_counts().head(5)
            summary = "\n".join([f"• **{t}**: {c} tickets" for t, c in counts.items()])
            reply = (
                f"**Team & Squad Workload Distribution:**\n{summary}\n\n"
                f"Visit the **Visualization** tab to view the complete interactive workload breakdown."
            )
        elif any(w in user_msg for w in ['product', 'service', 'module', 'system']):
            counts = df['product_or_service'].value_counts().head(5)
            summary = "\n".join([f"• **{p}**: {c} issues" for p, c in counts.items()])
            reply = (
                f"**Top Impacted Products & Services:**\n{summary}\n\n"
                f"Detailed product analytics are viewable in the **Visualization** tab."
            )
        elif any(w in user_msg for w in ['excel', 'export', 'download', 'csv', 'raw']):
            reply = (
                f"**Excel Data View:**\n"
                f"All **{total}** raw records are formatted as a spreadsheet in the **Excel** tab.\n"
                f"You can also download the dataset directly as an `.xlsx` file using the Export menu or the button in the Excel view."
            )
        else:
            # Check for specific ticket number match
            match = df[df['ticket_number'].str.lower().str.contains(user_msg, na=False) | df['subject'].str.lower().str.contains(user_msg, na=False)]
            if not match.empty:
                t = match.iloc[0]
                reply = (
                    f"**Ticket Found: {t['ticket_number']}**\n"
                    f"• **Subject:** {t['subject']}\n"
                    f"• **Priority:** {t['priority'].upper()}\n"
                    f"• **Status:** {t['status'].replace('_', ' ').title()}\n"
                    f"• **Product:** {t.get('product_or_service', 'Platform')}\n"
                    f"• **Assignee:** {t.get('assignee_name', 'Unassigned')}\n"
                    f"• **SLA Timing:** {'Breached (Over Time)' if t.get('sla_breached') else 'Within Time'}"
                )
            else:
                reply = (
                    f"I'm monitoring your active dataset of **{total}** records. Here are quick questions you can ask me:\n"
                    f"• *'Summarize uploaded bug data'*\n"
                    f"• *'How many NOC cases vs INC incidents?'*\n"
                    f"• *'Which tickets breached SLA?'*\n"
                    f"• *'Show critical P1 issues'*\n"
                    f"• *'Which team has the highest workload?'*"
                )

        return jsonify({'response': reply, 'reply': reply, 'timestamp': now_time})
    except Exception as e:
        return jsonify({'response': f"I encountered an error analyzing the dataset: {str(e)}", 'reply': f"I encountered an error analyzing the dataset: {str(e)}", 'timestamp': now_time}), 500

@app.route('/api/notifications')
def api_notifications():
    conn = get_db_connection()
    notifs = conn.execute("""
        SELECT n.*, t.ticket_number
        FROM notifications n
        LEFT JOIN tickets t ON n.ticket_id = t.id
        ORDER BY n.created_at DESC LIMIT 15
    """).fetchall()
    conn.close()
    return jsonify([dict(n) for n in notifs])

@app.route('/api/sql-console', methods=['POST'])
def api_sql_console():
    """Allows running safe SELECT queries against the database for Stage 03 verification."""
    data = request.json
    query = data.get('query', '').strip()

    if not query.lower().startswith('select'):
        return jsonify({'error': 'Only SELECT queries are permitted in the web console.'}), 400

    conn = get_db_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(query)
        columns = [description[0] for description in cursor.description] if cursor.description else []
        rows = [list(row) for row in cursor.fetchmany(100)]
        conn.close()
        return jsonify({'columns': columns, 'rows': rows, 'count': len(rows)})
    except Exception as e:
        conn.close()
        return jsonify({'error': str(e)}), 400

@app.route('/api/export/csv')
def export_csv():
    df = load_data()
    output = StringIO()
    df.to_csv(output, index=False)
    output.seek(0)
    return Response(
        output.getvalue(),
        mimetype="text/csv",
        headers={"Content-disposition": "attachment; filename=bug_records_export.csv"}
    )

@app.route('/api/export/excel')
def export_excel():
    df = load_data()
    output = BytesIO()
    with pd.ExcelWriter(output, engine='xlsxwriter') as writer:
        df.to_excel(writer, sheet_name='Bug Records', index=False)
    output.seek(0)
    return send_file(
        output,
        download_name="bug_records_export.xlsx",
        as_attachment=True,
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )

if __name__ == '__main__':
    print("Starting Bug Tracker System Server on http://127.0.0.1:5000 ...")
    app.run(host='127.0.0.1', port=5000, debug=False)
    

