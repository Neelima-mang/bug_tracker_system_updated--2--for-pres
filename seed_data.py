"""
Database Seeding Script for Bug Tracker System
Reads raw CSV data, prepares/cleans types, and populates SQLite database.
Follows Stage 02 (Data Preparation) and Stage 03 (Database Storage) of the Roadmap.
"""

import os
import sqlite3
import pandas as pd
import numpy as np

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, 'data')
DB_PATH = os.path.join(BASE_DIR, 'database', 'bug_tracker.db')

def init_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    cursor = conn.cursor()

    # Drop existing tables
    tables = [
        'attachments', 'feedback', 'notifications', 'ticket_history',
        'messages', 'tickets', 'users', 'sla_policies', 'categories', 'teams'
    ]
    for tbl in tables:
        cursor.execute(f"DROP TABLE IF EXISTS {tbl}")

    # 1. Teams
    cursor.execute("""
    CREATE TABLE teams (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        manager_id INTEGER,
        is_active BOOLEAN DEFAULT 1,
        created_at TEXT,
        updated_at TEXT
    )
    """)

    # 2. Categories
    cursor.execute("""
    CREATE TABLE categories (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        is_internal_only BOOLEAN DEFAULT 0,
        default_priority TEXT DEFAULT 'medium'
    )
    """)

    # 3. SLA Policies
    cursor.execute("""
    CREATE TABLE sla_policies (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        priority TEXT NOT NULL,
        response_target_hours REAL NOT NULL,
        resolution_target_hours REAL NOT NULL
    )
    """)

    # 4. Users
    cursor.execute("""
    CREATE TABLE users (
        id INTEGER PRIMARY KEY,
        username TEXT NOT NULL,
        email TEXT NOT NULL,
        first_name TEXT,
        last_name TEXT,
        role TEXT NOT NULL,
        department TEXT,
        job_title TEXT,
        phone_number TEXT,
        is_staff BOOLEAN DEFAULT 0,
        is_superuser BOOLEAN DEFAULT 0,
        is_active BOOLEAN DEFAULT 1,
        date_joined TEXT
    )
    """)

    # 5. Tickets (Bugs)
    cursor.execute("""
    CREATE TABLE tickets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ticket_number TEXT UNIQUE NOT NULL,
        created_by_id INTEGER,
        assigned_to_id INTEGER,
        assigned_team_id INTEGER,
        subject TEXT NOT NULL,
        description TEXT,
        category_id INTEGER,
        subcategory TEXT,
        priority TEXT NOT NULL,
        status TEXT NOT NULL,
        product_or_service TEXT,
        affected_module TEXT,
        impact TEXT,
        channel TEXT,
        is_internal BOOLEAN DEFAULT 0,
        resolution_summary TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT,
        assigned_at TEXT,
        first_response_at TEXT,
        resolved_at TEXT,
        closed_at TEXT,
        reopened_at TEXT,
        response_due_at TEXT,
        resolution_due_at TEXT,
        sla_breached BOOLEAN DEFAULT 0,
        ai_suggested_category TEXT,
        ai_suggested_priority TEXT,
        ai_confidence_score REAL,
        FOREIGN KEY (created_by_id) REFERENCES users(id),
        FOREIGN KEY (assigned_to_id) REFERENCES users(id),
        FOREIGN KEY (assigned_team_id) REFERENCES teams(id),
        FOREIGN KEY (category_id) REFERENCES categories(id)
    )
    """)

    # 6. Messages
    cursor.execute("""
    CREATE TABLE messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ticket_id INTEGER NOT NULL,
        sender_id INTEGER,
        message TEXT NOT NULL,
        is_internal_note BOOLEAN DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT,
        FOREIGN KEY (ticket_id) REFERENCES tickets(id),
        FOREIGN KEY (sender_id) REFERENCES users(id)
    )
    """)

    # 7. Ticket History / Audit Log
    cursor.execute("""
    CREATE TABLE ticket_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ticket_id INTEGER NOT NULL,
        actor_id INTEGER,
        action TEXT NOT NULL,
        field_changed TEXT,
        old_value TEXT,
        new_value TEXT,
        metadata TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (ticket_id) REFERENCES tickets(id),
        FOREIGN KEY (actor_id) REFERENCES users(id)
    )
    """)

    # 8. Notifications
    cursor.execute("""
    CREATE TABLE notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        recipient_id INTEGER NOT NULL,
        notification_type TEXT NOT NULL,
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        ticket_id INTEGER,
        is_read BOOLEAN DEFAULT 0,
        created_at TEXT NOT NULL,
        read_at TEXT,
        FOREIGN KEY (recipient_id) REFERENCES users(id),
        FOREIGN KEY (ticket_id) REFERENCES tickets(id)
    )
    """)

    # 9. Feedback (CSAT)
    cursor.execute("""
    CREATE TABLE feedback (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ticket_id INTEGER NOT NULL,
        submitted_by_id INTEGER NOT NULL,
        rating INTEGER NOT NULL,
        comments TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (ticket_id) REFERENCES tickets(id),
        FOREIGN KEY (submitted_by_id) REFERENCES users(id)
    )
    """)

    # 10. Attachments
    cursor.execute("""
    CREATE TABLE attachments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ticket_id INTEGER NOT NULL,
        message_id INTEGER,
        uploaded_by_id INTEGER,
        file TEXT NOT NULL,
        original_filename TEXT NOT NULL,
        file_size INTEGER,
        content_type TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (ticket_id) REFERENCES tickets(id),
        FOREIGN KEY (uploaded_by_id) REFERENCES users(id)
    )
    """)

    # Create Indexes for performance
    cursor.execute("CREATE INDEX idx_tickets_status ON tickets(status)")
    cursor.execute("CREATE INDEX idx_tickets_priority ON tickets(priority)")
    cursor.execute("CREATE INDEX idx_tickets_assigned_to ON tickets(assigned_to_id)")
    cursor.execute("CREATE INDEX idx_tickets_team ON tickets(assigned_team_id)")
    cursor.execute("CREATE INDEX idx_tickets_created_at ON tickets(created_at)")
    cursor.execute("CREATE INDEX idx_messages_ticket ON messages(ticket_id)")
    cursor.execute("CREATE INDEX idx_history_ticket ON ticket_history(ticket_id)")

    conn.commit()
    return conn

def clean_df(df):
    """Converts numpy nan / float nans to None for proper SQL null insertion"""
    return df.replace({np.nan: None})

def seed_all():
    conn = init_db()

    # Load and insert teams
    teams_df = pd.read_csv(os.path.join(DATA_DIR, 'teams.csv'))
    clean_df(teams_df).to_sql('teams', conn, if_exists='append', index=False)

    # Load and insert categories
    categories_df = pd.read_csv(os.path.join(DATA_DIR, 'categories.csv'))
    clean_df(categories_df).to_sql('categories', conn, if_exists='append', index=False)

    # Load and insert sla_policies
    sla_df = pd.read_csv(os.path.join(DATA_DIR, 'sla_policies.csv'))
    clean_df(sla_df).to_sql('sla_policies', conn, if_exists='append', index=False)

    # Load and insert users
    users_df = pd.read_csv(os.path.join(DATA_DIR, 'users.csv'))
    clean_df(users_df).to_sql('users', conn, if_exists='append', index=False)

    # Load and insert tickets
    tickets_df = pd.read_csv(os.path.join(DATA_DIR, 'tickets.csv'))
    clean_df(tickets_df).to_sql('tickets', conn, if_exists='append', index=False)

    # Load and insert messages
    messages_df = pd.read_csv(os.path.join(DATA_DIR, 'messages.csv'))
    clean_df(messages_df).to_sql('messages', conn, if_exists='append', index=False)

    # Load and insert ticket_history
    history_df = pd.read_csv(os.path.join(DATA_DIR, 'ticket_history.csv'))
    clean_df(history_df).to_sql('ticket_history', conn, if_exists='append', index=False)

    # Load and insert notifications
    notif_df = pd.read_csv(os.path.join(DATA_DIR, 'notifications.csv'))
    clean_df(notif_df).to_sql('notifications', conn, if_exists='append', index=False)

    # Load and insert feedback
    feedback_df = pd.read_csv(os.path.join(DATA_DIR, 'feedback.csv'))
    clean_df(feedback_df).to_sql('feedback', conn, if_exists='append', index=False)

    # Load and insert attachments
    attach_df = pd.read_csv(os.path.join(DATA_DIR, 'attachments.csv'))
    clean_df(attach_df).to_sql('attachments', conn, if_exists='append', index=False)

    cursor = conn.cursor()
    print("Database seeding completed successfully! Verification counts:")
    for tbl in ['teams', 'categories', 'sla_policies', 'users', 'tickets', 'messages', 'ticket_history', 'notifications', 'feedback', 'attachments']:
        cursor.execute(f"SELECT COUNT(*) FROM {tbl}")
        print(f"  {tbl}: {cursor.fetchone()[0]} rows")

    conn.close()

if __name__ == '__main__':
    seed_all()

