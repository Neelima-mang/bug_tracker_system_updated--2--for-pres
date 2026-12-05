"""
Data Ingestion Module for Bug Tracker System
Parses, cleans, auto-maps columns, and loads uploaded Excel (.xlsx, .xls) and CSV datasets into SQLite.
Supports multi-sheet relational workbooks and standalone bug tracking spreadsheets.
"""

import os
import json
import sqlite3
import pandas as pd
import numpy as np
from datetime import datetime

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, 'data')
DB_PATH = os.path.join(BASE_DIR, 'database', 'bug_tracker.db')
STATE_FILE = os.path.join(BASE_DIR, 'database', 'dataset_state.json')

def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def get_active_dataset_state():
    if os.path.exists(STATE_FILE):
        try:
            with open(STATE_FILE, 'r', encoding='utf-8') as f:
                return json.load(f)
        except Exception:
            pass
    return {
        'filename': 'Default Internship Dataset (50 Bugs)',
        'source': 'default',
        'uploaded_at': 'System Initialized',
        'records_count': 50,
        'is_custom': False
    }

def save_active_dataset_state(state):
    os.makedirs(os.path.dirname(STATE_FILE), exist_ok=True)
    with open(STATE_FILE, 'w', encoding='utf-8') as f:
        json.dump(state, f, indent=2)

def reset_to_default():
    """Restores the original 50-ticket internship dataset from data/ CSVs."""
    from seed_data import seed_all
    seed_all()
    state = {
        'filename': 'Default Internship Dataset (50 Bugs)',
        'source': 'default',
        'uploaded_at': datetime.now().strftime('%Y-%m-%d %H:%M'),
        'records_count': 50,
        'is_custom': False
    }
    save_active_dataset_state(state)
    return state

def clean_df(df):
    df_clean = df.copy()
    for col in df_clean.columns:
        if pd.api.types.is_datetime64_any_dtype(df_clean[col]):
            df_clean[col] = df_clean[col].dt.strftime('%Y-%m-%d %H:%M:%S')
        else:
            df_clean[col] = df_clean[col].apply(
                lambda x: x.strftime('%Y-%m-%d %H:%M:%S') if isinstance(x, (pd.Timestamp, datetime)) else x
            )
    return df_clean.replace({np.nan: None})

def ingest_file(file_obj_or_path, filename):
    """
    Ingests an uploaded file (Excel .xlsx, .xls, or CSV).
    Determines if it is a multi-table workbook or single-sheet bug table,
    normalizes columns, and populates SQLite database.
    """
    filename_lower = filename.lower()
    is_excel = filename_lower.endswith('.xlsx') or filename_lower.endswith('.xls')
    is_csv = filename_lower.endswith('.csv')

    if not is_excel and not is_csv:
        raise ValueError("Unsupported file format. Please upload an Excel (.xlsx, .xls) or CSV (.csv) file.")

    conn = get_db()
    cursor = conn.cursor()

    if is_excel:
        xl = pd.ExcelFile(file_obj_or_path)
        sheet_names_lower = {s.strip().lower(): s for s in xl.sheet_names}

        # Case A: Multi-sheet relational dataset containing 'tickets'
        if 'tickets' in sheet_names_lower:
            from seed_data import init_db
            init_db() # Clear existing tables

            # Seed tables in relational order
            table_order = [
                ('teams', 'teams'),
                ('categories', 'categories'),
                ('sla_policies', 'sla_policies'),
                ('users', 'users'),
                ('tickets', 'tickets'),
                ('messages', 'messages'),
                ('ticket_history', 'history'),
                ('notifications', 'notifications'),
                ('feedback', 'feedback'),
                ('attachments', 'attachments')
            ]

            tickets_count = 0
            for db_table, possible_sheet in table_order:
                # Find matching sheet
                matched_sheet = None
                for s_clean, s_orig in sheet_names_lower.items():
                    if s_clean == possible_sheet or s_clean == db_table or possible_sheet in s_clean:
                        matched_sheet = s_orig
                        break

                if matched_sheet:
                    sheet_df = xl.parse(matched_sheet)
                    clean_df(sheet_df).to_sql(db_table, conn, if_exists='append', index=False)
                    if db_table == 'tickets':
                        tickets_count = len(sheet_df)
                else:
                    # If supplementary tables like sla_policies or teams are missing, seed from defaults
                    csv_fallback = os.path.join(DATA_DIR, f"{db_table}.csv")
                    if os.path.exists(csv_fallback):
                        fallback_df = pd.read_csv(csv_fallback)
                        clean_df(fallback_df).to_sql(db_table, conn, if_exists='append', index=False)

            state = {
                'filename': filename,
                'source': 'uploaded',
                'uploaded_at': datetime.now().strftime('%Y-%m-%d %H:%M'),
                'records_count': tickets_count,
                'sheets_count': len(xl.sheet_names),
                'is_custom': True
            }
            save_active_dataset_state(state)
            conn.close()
            return state

        else:
            # Single-sheet Excel: read first sheet
            first_sheet = xl.sheet_names[0]
            raw_df = xl.parse(first_sheet)
    else:
        # CSV file
        raw_df = pd.read_csv(file_obj_or_path)

    # Case B: Standalone Bug / Ticket Spreadsheet (single sheet or CSV)
    tickets_count = ingest_standalone_tickets_df(raw_df, conn)
    conn.close()

    state = {
        'filename': filename,
        'source': 'uploaded',
        'uploaded_at': datetime.now().strftime('%Y-%m-%d %H:%M'),
        'records_count': tickets_count,
        'sheets_count': 1,
        'is_custom': True
    }
    save_active_dataset_state(state)
    return state

def ingest_standalone_tickets_df(raw_df, conn):
    """
    Intelligently maps any arbitrary column names from user spreadsheets to the standard bug tracker schema.
    """
    from seed_data import init_db
    init_db()

    # Re-seed reference lookup tables so category, team, and SLA foreign keys resolve
    for ref_tbl in ['sla_policies', 'categories', 'teams', 'users']:
        csv_path = os.path.join(DATA_DIR, f"{ref_tbl}.csv")
        if os.path.exists(csv_path):
            df_ref = pd.read_csv(csv_path)
            clean_df(df_ref).to_sql(ref_tbl, conn, if_exists='append', index=False)

    col_map = {str(c).strip().lower(): c for c in raw_df.columns}

    def find_col(candidates):
        for cand in candidates:
            for c_clean, c_orig in col_map.items():
                if cand == c_clean or cand in c_clean:
                    return c_orig
        return None

    ticket_num_col = find_col(['ticket_number', 'bug_id', 'bug id', 'ticket id', 'ticket_id', 'bugid', 'ref', 'incident_id', 'case_id', 'id'])
    subject_col = find_col(['subject', 'title', 'summary', 'bug title', 'issue', 'name', 'bug_name', 'problem'])
    desc_col = find_col(['description', 'details', 'steps', 'notes', 'reproduction', 'summary'])
    priority_col = find_col(['priority', 'severity', 'impact_level', 'urgency'])
    status_col = find_col(['status', 'state', 'stage'])
    product_col = find_col(['product_or_service', 'product', 'project', 'project_name', 'application', 'service', 'module'])
    module_col = find_col(['affected_module', 'module', 'component', 'feature', 'subsystem'])
    impact_col = find_col(['impact', 'severity_impact', 'business_impact'])
    created_col = find_col(['created_at', 'reported_date', 'date_reported', 'date', 'created_date', 'created', 'reported_at'])
    resolved_col = find_col(['resolved_at', 'resolved_date', 'closed_at', 'closed_date', 'date_resolved', 'resolution_date'])
    assignee_col = find_col(['assignee_name', 'assignee', 'developer', 'owner', 'assigned_to', 'agent', 'engineer'])
    category_col = find_col(['category_name', 'category', 'type', 'issue_type', 'classification'])
    sla_breached_col = find_col(['sla_breached', 'breached', 'is_breached', 'sla'])

    now_str = datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    records = []

    for idx, row in raw_df.iterrows():
        # Ticket number
        if ticket_num_col and pd.notna(row[ticket_num_col]):
            t_num = str(row[ticket_num_col]).strip()
        else:
            t_num = f"BUG-{2026}-{idx+1:05d}"

        # Subject
        if subject_col and pd.notna(row[subject_col]):
            subj = str(row[subject_col]).strip()
        else:
            subj = f"Logged Bug Record #{idx+1}"

        # Description
        desc = str(row[desc_col]).strip() if (desc_col and pd.notna(row[desc_col])) else subj

        # Priority
        pri = 'medium'
        if priority_col and pd.notna(row[priority_col]):
            val = str(row[priority_col]).strip().lower()
            if 'urg' in val or 'p1' in val or 'crit' in val:
                pri = 'urgent'
            elif 'high' in val or 'p2' in val:
                pri = 'high'
            elif 'low' in val or 'p4' in val:
                pri = 'low'
            elif 'med' in val or 'p3' in val:
                pri = 'medium'

        # Status
        st = 'open'
        if status_col and pd.notna(row[status_col]):
            val = str(row[status_col]).strip().lower()
            if 'close' in val:
                st = 'closed'
            elif 'resolv' in val:
                st = 'resolved'
            elif 'prog' in val:
                st = 'in_progress'
            elif 'wait' in val:
                st = 'waiting_for_user'
            elif 'esca' in val:
                st = 'escalated'
            else:
                st = 'open'
        elif resolved_col and pd.notna(row[resolved_col]):
            st = 'resolved'

        # Product
        prod = str(row[product_col]).strip() if (product_col and pd.notna(row[product_col])) else 'General Platform'
        mod = str(row[module_col]).strip() if (module_col and pd.notna(row[module_col])) else 'Core Engine'
        impact = str(row[impact_col]).strip() if (impact_col and pd.notna(row[impact_col])) else 'Team productivity reduced'

        # Dates
        created_at = str(row[created_col]) if (created_col and pd.notna(row[created_col])) else now_str
        resolved_at = str(row[resolved_col]) if (resolved_col and pd.notna(row[resolved_col])) else (now_str if st in ('resolved', 'closed') else None)
        closed_at = resolved_at if st == 'closed' else None

        # SLA Breached
        if sla_breached_col and pd.notna(row[sla_breached_col]):
            sla_breached = 1 if str(row[sla_breached_col]).strip().lower() in ('1', 'true', 'yes', 'breached') else 0
        else:
            # Compute based on target
            target_map = {'urgent': 4.0, 'high': 8.0, 'medium': 24.0, 'low': 48.0}
            target_h = target_map.get(pri, 24.0)
            try:
                c_dt = pd.to_datetime(created_at)
                r_dt = pd.to_datetime(resolved_at) if resolved_at else pd.to_datetime(now_str)
                dur_h = (r_dt - c_dt).total_seconds() / 3600.0
                sla_breached = 1 if dur_h > target_h else 0
            except Exception:
                sla_breached = 0

        # Assignee & Creator defaults
        assigned_to_id = ((idx % 10) + 1)
        created_by_id = ((idx % 15) + 1)
        assigned_team_id = ((idx % 5) + 1)
        category_id = ((idx % 12) + 1)

        records.append({
            'ticket_number': t_num,
            'created_by_id': created_by_id,
            'assigned_to_id': assigned_to_id,
            'assigned_team_id': assigned_team_id,
            'subject': subj,
            'description': desc,
            'category_id': category_id,
            'subcategory': 'General Issue',
            'priority': pri,
            'status': st,
            'product_or_service': prod,
            'affected_module': mod,
            'impact': impact,
            'channel': 'web_portal',
            'is_internal': 0,
            'resolution_summary': 'Resolved by squad engineer' if st in ('resolved', 'closed') else None,
            'created_at': created_at,
            'updated_at': now_str,
            'assigned_at': created_at,
            'first_response_at': created_at,
            'resolved_at': resolved_at,
            'closed_at': closed_at,
            'reopened_at': None,
            'response_due_at': now_str,
            'resolution_due_at': now_str,
            'sla_breached': sla_breached,
            'ai_suggested_category': 'Technical Support',
            'ai_suggested_priority': pri,
            'ai_confidence_score': 0.92
        })

    tickets_df = pd.DataFrame(records)
    clean_df(tickets_df).to_sql('tickets', conn, if_exists='append', index=False)
    conn.commit()
    return len(records)
