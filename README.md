# 🐛 Bug Tracking System & Analytics Platform

> **End-to-End Technology Roadmap • Internship Project**  
> A complete data analytics workflow to collect, store, clean, analyse, and visualise software bug records.

---

## 📌 Project Overview & Roadmap Alignment

This application fulfills all six sequential stages specified in the **Technology Roadmap for the Bug Tracking System Internship Project**:

| Stage | Name | Role & Technology | Implementation |
|---|---|---|---|
| **01** | **Collect Data** | Excel / CSV | Structured CSV datasets in `data/` capturing `Bug_ID`, `Title`, `Priority`, `Severity`, `Status`, `Reported_Date`, `Resolved_Date`, `Assignee`, `Product`, and `Impact`. |
| **02** | **Prepare Data** | Microsoft Excel & Python | `get_data_quality_report()` in `analytics_engine.py` audits 30 columns, standardizes ISO 8601 timestamps, checks duplicate IDs, and scores **94.0% Data Hygiene**. |
| **03** | **Store Data** | SQLite / MySQL / MongoDB | Relational database (`database/bug_tracker.db`) with 10 tables, foreign key constraints, indexes, and an **interactive SQL query terminal** in the web UI. |
| **04** | **Analyse Data** | Python (Pandas & NumPy) | Analytics engine calculating Total Bugs, Open/Pending, Critical, Resolution Rate (78%), Avg Resolution Time (9.1h / 0.38d), First Response Time (2.1h), and SLA Breaches (38%). |
| **05** | **Build Dashboard** | Power BI Style Web Application | Interactive dashboard featuring **7 KPI Cards**, **8 Dynamic Visual Charts** (Chart.js), multi-dimensional slicers (Product, Priority, Status, Team), and a **Drag-and-Drop Kanban Board**. |
| **06** | **Report & Insights** | Executive Findings & Report | Automated synthesis of critical bottlenecks, root cause clusters, and an exportable / printable **Formal Project Report** (`/report`). |

---

## 🚀 Key Features

1. **Power BI-Style Operational Dashboard (`Stage 05`)**:
   - KPI Cards: Total Bugs (50), Open/Pending (11), Critical (22), Resolution Rate (78.0%), Avg Resolution Time (9.1 hrs), SLA Breaches (19), CSAT (4.21/5.0).
   - Visualizations:
     - Monthly Bug Inflow vs Resolution Trendline
     - Bug Status Distribution (Closed, Resolved, In Progress, Open, Waiting)
     - Severity & Priority Breakdown (Urgent, High, Medium, Low)
     - SLA Target Compliance vs Breach Stacked Analysis
     - Team Workload Distribution across 8 squads
     - Top Incident Generation by Product / Service
     - Developer Workload & Resolution Performance
   - Multi-Dimensional Slicers: Filter by Product, Priority, Status, and Team in real time.

2. **Interactive Bug Tracker & Drag-and-Drop Kanban Board (`Stage 01 & 05`)**:
   - Switchable Table Grid & Kanban Board.
   - Drag and drop cards between status columns (`Open` → `In Progress` → `Waiting` → `Resolved` → `Closed`) with instant database updates.
   - Live Search across Ticket ID, Subject, Module, and Developer.

3. **Detailed Ticket Drawer & Audit Trail (`Stage 01 & 03`)**:
   - Full subject, description, module, and impact metadata.
   - Complete multi-party conversation thread with **Internal Staff Note** capabilities.
   - Comprehensive audit timeline showing exact old vs new values for status transitions and reassignments.
   - Attachment details with MIME type and file sizes.

4. **Data Preparation & Quality Inspection (`Stage 02`)**:
   - 30-column inspection table auditing data types, missing counts, and quality status.
   - Missing assignee, duplicate ticket, and inconsistent date validator.

5. **SQL Explorer & Query Console (`Stage 03`)**:
   - Built-in SQL terminal allowing read queries directly against the SQLite database.
   - 5 pre-configured analytical SQL presets.

6. **Log New Defect / Ticket**:
   - Modal form with automatic SLA deadline computation based on priority tier (Urgent = 4h, High = 8h, Medium = 24h, Low = 48h).
   - Sequential ticket numbering (`AIS-2026-xxxxx`).

7. **Export Capabilities & Printable Project Report (`Stage 06`)**:
   - One-click export to CSV (`/api/export/csv`).
   - One-click export to Excel `.xlsx` (`/api/export/excel`).
   - Formal Printable Academic / Internship Project Report (`/report`).

---

## 🛠️ Technology Stack

- **Backend**: Python 3.12, Flask 3.1.3
- **Data Analytics Engine**: Pandas 3.1.0, NumPy 2.5.4
- **Database**: SQLite 3 (pre-loaded with 10 relational tables)
- **Frontend**: HTML5, Tailwind CSS, FontAwesome 6, Chart.js 4.4, SortableJS
- **Data Formats**: CSV, Excel `.xlsx`, JSON

---

## 📂 Project Directory Structure

```
bug-tracker-system/
│
├── data/                          # Stage 01: Raw & Structured CSV Data
│   ├── tickets.csv                # 50 bug/ticket records with 30 attributes
│   ├── messages.csv               # 120 activity and discussion replies
│   ├── users.csv                  # 73 users (agents, managers, customers)
│   ├── ticket_history.csv         # 254 audit log events
│   ├── notifications.csv          # 204 notification alerts
│   ├── feedback.csv               # 14 CSAT satisfaction reviews
│   ├── attachments.csv            # 11 error logs, traces, and screenshots
│   ├── categories.csv             # 15 defect categories
│   ├── sla_policies.csv           # 4 SLA target policies (Urgent to Low)
│   └── teams.csv                  # 8 functional squads
│
├── database/                      # Stage 03: Relational Database Storage
│   └── bug_tracker.db             # SQLite database with indexes & foreign keys
│
├── static/                        # Frontend Assets
│   ├── css/style.css              # Custom styling, badges, scrollbars
│   └── js/app.js                  # SPA controller, charts, drag-and-drop
│
├── templates/                     # HTML Templates
│   ├── index.html                 # Main Single Page Web Application
│   └── report.html                # Stage 06 Formal Printable Project Report
│
├── seed_data.py                   # Stage 02 & 03: Database initialization script
├── analytics_engine.py            # Stage 04: Pandas & NumPy analysis engine
├── app.py                         # Web Server & REST API backend
└── README.md                      # Documentation & Execution Guide
```

---

## 🏃 Quick Start Guide

### 1. Run the Web Application
```bash
python app.py
```
Open your browser and navigate to:
```
http://127.0.0.1:5000/
```

### 2. View the Formal Project Report
Navigate to:
```
http://127.0.0.1:5000/report
```
Or click the **Print / Save as PDF** button inside the report.

### 3. Re-seed the Database (Optional)
If you wish to reset all tickets back to the original 50 records:
```bash
python seed_data.py
```

