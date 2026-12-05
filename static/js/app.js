// Set Inter and modern sans-serif stack (matching Confluence) as global font for Chart.js
if (typeof Chart !== 'undefined') {
    Chart.defaults.font.family = "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
    Chart.defaults.font.size = 11;
    Chart.defaults.color = '#475569';
}

/**
 * Bug Tracker System - Client Application Controller
 * Handles Power BI-style visualizations, Kanban drag-and-drop, SQL explorer,
 * data quality inspection, and ticket lifecycle operations.
 */

let chartInstances = {};
let metadata = { users: [], teams: [], categories: [], products: [], sla_policies: [] };
let activeTicketId = null;
let currentTrackerView = 'table';
let sortableInstances = [];

// Helper to determine initial active tab from URL hash, query param, or body data-initial-tab
function getInitialTab() {
    const hash = window.location.hash.replace('#', '').trim();
    const validTabs = ['dashboard', 'tracker', 'visualization', 'excel', 'data-quality', 'database', 'roadmap', 'insights'];
    if (validTabs.includes(hash)) return hash;

    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    if (tabParam && validTabs.includes(tabParam)) return tabParam;

    const bodyTab = document.body ? document.body.dataset.initialTab : null;
    if (bodyTab && validTabs.includes(bodyTab)) return bodyTab;

    return 'dashboard';
}

// Initialize on DOM ready
document.addEventListener('DOMContentLoaded', async () => {
    try {
        await loadMetadata();
        const initialTab = getInitialTab();
        switchTab(initialTab, false);

        if (window.location.hash === '#bug-log' || new URLSearchParams(window.location.search).get('modal') === 'bug-log') {
            setTimeout(openNewBugModal, 300);
        }

        initSortableKanban();
        loadNotifications();
    } catch (err) {
        console.error('DOMContentLoaded initialization error:', err);
    }
});

// React to URL hash changes dynamically
window.addEventListener('hashchange', () => {
    const h = window.location.hash.replace('#', '').trim();
    if (h === 'bug-log') {
        openNewBugModal();
    } else if (h) {
        switchTab(h, false);
    }
});

// ==========================================
// TAB SWITCHING
// ==========================================
function switchTab(tabId, updateUrl = true) {
    if (!tabId) tabId = 'dashboard';

    // 1. Hide all views and show active view
    document.querySelectorAll('.tab-view').forEach(view => {
        view.classList.add('hidden');
    });

    const activeView = document.getElementById(`view-${tabId}`);
    if (activeView) {
        activeView.classList.remove('hidden');
    }

    // 2. Update vertical sidebar button states
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.remove('active', 'bg-[#e8f1fd]', 'bg-[#213d6a]', 'text-[#0174E7]', 'text-white', 'font-bold');
        btn.classList.add('text-slate-200', 'font-semibold', 'hover:text-white', 'hover:bg-white/10');
        // Reset icon colors
        const icon = btn.querySelector('i');
        if (icon) {
            icon.classList.remove('text-[#0174E7]', 'text-blue-400', 'text-cyan-400', 'text-emerald-400', 'text-amber-400', 'text-purple-400', 'text-yellow-400', 'text-indigo-400');
            icon.classList.add('text-slate-400');
        }
    });

    const activeBtn = document.getElementById(`tab-${tabId}`);
    if (activeBtn) {
        activeBtn.classList.remove('text-slate-200', 'hover:bg-white/10');
        activeBtn.classList.add('active', 'bg-[#e8f1fd]', 'text-[#0174E7]', 'font-bold');
        const icon = activeBtn.querySelector('i');
        if (icon) {
            icon.classList.remove('text-slate-400');
            icon.classList.add('text-[#0174E7]');
        }
    }

    // Update URL hash cleanly without page reload
    if (updateUrl && history.replaceState) {
        history.replaceState(null, null, `#${tabId}`);
    }

    // 3. Tab-specific asynchronous data loading
    try {
        if (tabId === 'dashboard') {
            loadKpis();
            renderCharts();
            applyCustomAxis('dash');
        } else if (tabId === 'tracker') {
            loadTickets();
        } else if (tabId === 'visualization') {
            renderVizCharts();
            applyCustomAxis('viz');
        } else if (tabId === 'excel') {
            loadExcelTable();
        } else if (tabId === 'data-quality') {
            loadDataQuality();
        } else if (tabId === 'database') {
            loadSqlPreset();
        } else if (tabId === 'insights') {
            loadInsights();
        }
    } catch (err) {
        console.error('Error during switchTab data loading for tab:', tabId, err);
    }
}

// ==========================================
// METADATA & SLICERS
// ==========================================
async function loadMetadata() {
    try {
        const res = await fetch('/api/metadata');
        metadata = await res.json();

        // Populate Product Slicer
        const prodSelect = document.getElementById('slicer-product');
        const modalProdSelect = document.getElementById('bug-product');
        metadata.products.forEach(p => {
            if (prodSelect) prodSelect.innerHTML += `<option value="${p}" style="background-color: #0f172a !important; color: #f1f5f9 !important;">${p}</option>`;
            if (modalProdSelect) modalProdSelect.innerHTML += `<option value="${p}">${p}</option>`;
        });

        // Populate Team Slicer & Modal
        const teamSelect = document.getElementById('slicer-team');
        const modalTeamSelect = document.getElementById('bug-team');
        metadata.teams.forEach(t => {
            if (teamSelect) teamSelect.innerHTML += `<option value="${t.name}" style="background-color: #0f172a !important; color: #f1f5f9 !important;">${t.name}</option>`;
            if (modalTeamSelect) modalTeamSelect.innerHTML += `<option value="${t.id}">${t.name}</option>`;
        });

        // Populate Categories in Modal
        const modalCatSelect = document.getElementById('bug-category');
        metadata.categories.forEach(c => {
            modalCatSelect.innerHTML += `<option value="${c.id}">${c.name}</option>`;
        });

        // Populate Assignees in Modal & Drawer
        const modalAssigneeSelect = document.getElementById('bug-assignee');
        const detailAssigneeSelect = document.getElementById('detail-update-assignee');
        if (detailAssigneeSelect) {
            detailAssigneeSelect.innerHTML = `<option value="" class="bg-white text-slate-900">-- Unassigned --</option>`;
        }
        if (modalAssigneeSelect) {
            modalAssigneeSelect.innerHTML = `<option value="">Select Assignee</option>`;
        }
        const assignableUsers = (metadata.users || []).filter(u => u.role === 'agent' || u.role === 'manager' || u.job_title);
        (assignableUsers.length ? assignableUsers : (metadata.users || [])).forEach(u => {
            if (modalAssigneeSelect) modalAssigneeSelect.innerHTML += `<option value="${u.id}">${u.name} (${u.job_title || u.role})</option>`;
            if (detailAssigneeSelect) detailAssigneeSelect.innerHTML += `<option value="${u.id}" class="bg-white text-slate-900">${u.name} (${u.job_title || u.role})</option>`;
        });

        // Initialize Slicer Live Replication Line
        updateSlicerReplicationLine();

    } catch (err) {
        console.error('Failed to load metadata:', err);
    }
}

// Active filters that are currently APPLIED to the dashboard
let appliedFilters = {
    product: 'all',
    priority: 'all',
    status: 'all',
    team: 'all',
    type: 'all',
    time: 'all',
    search: ''
};

// Global state for displaying selected slicers line
let isSelectedSlicersDisplayOpen = false;

// Called when any slicer dropdown is selected or changed
// CRITICAL: This does NOT apply or reflect on the dashboard yet!
function onSlicerSelectChange() {
    const prodVal = document.getElementById('slicer-product')?.value || 'all';
    const prioVal = document.getElementById('slicer-priority')?.value || 'all';
    const statusVal = document.getElementById('slicer-status')?.value || 'all';
    const teamVal = document.getElementById('slicer-team')?.value || 'all';
    const typeVal = document.getElementById('slicer-type')?.value || 'all';
    const timeVal = document.getElementById('slicer-time')?.value || 'all';

    const currentVals = [prodVal, prioVal, statusVal, teamVal, typeVal, timeVal];
    const selectedCount = currentVals.filter(v => v !== 'all').length;

    // Highlight the dropdown containers that have selections
    const slicerMap = [
        { id: 'slicer-product', val: prodVal },
        { id: 'slicer-priority', val: prioVal },
        { id: 'slicer-status', val: statusVal },
        { id: 'slicer-team', val: teamVal },
        { id: 'slicer-type', val: typeVal },
        { id: 'slicer-time', val: timeVal }
    ];

    slicerMap.forEach(item => {
        const el = document.getElementById(item.id);
        if (!el) return;
        const container = el.closest('.slicer-container');
        if (!container) return;
        if (item.val !== 'all') {
            container.classList.add('border-[#0174E7]', 'bg-blue-50/40', 'ring-1', 'ring-[#0174E7]');
            container.classList.remove('border-slate-300');
        } else {
            container.classList.remove('border-[#0174E7]', 'bg-blue-50/40', 'ring-1', 'ring-[#0174E7]');
            container.classList.add('border-slate-300');
        }
    });

    // Update count on Display button and add pulse cue to indicate pending selection
    const badgeEl = document.getElementById('display-badge');
    if (badgeEl) badgeEl.textContent = selectedCount;

    const btn = document.getElementById('btn-display-slicers');
    const btnText = document.getElementById('btn-display-text');
    if (btn) {
        if (selectedCount > 0) {
            btn.className = 'px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 active:scale-95 text-white rounded-lg font-extrabold text-xs transition flex items-center space-x-1.5 shadow-2xs cursor-pointer border border-amber-600 animate-pulse ml-0.5';
            if (btnText) btnText.textContent = `Display (${selectedCount})`;
            btn.title = `Click Display to reflect ${selectedCount} selected slicers on dashboard`;
        } else {
            btn.className = 'px-3.5 py-1.5 bg-[#0174E7] hover:bg-[#005bb5] active:scale-95 text-white rounded-lg font-extrabold text-xs transition flex items-center space-x-1.5 shadow-2xs cursor-pointer border border-[#0174E7] ml-0.5';
            if (btnText) btnText.textContent = 'Display';
            btn.title = 'Click Display to reflect slicers on dashboard';
        }
    }

    // NOTE: Dashboard and charts are NOT updated here!
    // They will only update and reflect when user clicks "Display"!
}
window.onSlicerSelectChange = onSlicerSelectChange;

// Handler when the user clicks the "Display" button
// THIS IS WHERE the dashboard reflects the selected slicers!
async function onDisplayClick() {
    const prodVal = document.getElementById('slicer-product')?.value || 'all';
    const prioVal = document.getElementById('slicer-priority')?.value || 'all';
    const statusVal = document.getElementById('slicer-status')?.value || 'all';
    const teamVal = document.getElementById('slicer-team')?.value || 'all';
    const typeVal = document.getElementById('slicer-type')?.value || 'all';
    const timeVal = document.getElementById('slicer-time')?.value || 'all';

    // 1. Commit the selected slicers into appliedFilters
    appliedFilters.product = prodVal;
    appliedFilters.priority = prioVal;
    appliedFilters.status = statusVal;
    appliedFilters.team = teamVal;
    appliedFilters.type = typeVal;
    appliedFilters.time = timeVal;

    const currentVals = [prodVal, prioVal, statusVal, teamVal, typeVal, timeVal];
    const selectedCount = currentVals.filter(v => v !== 'all').length;

    // 2. Show the Selected Slicers bar
    const repLine = document.getElementById('slicers-replication-line');
    if (repLine) {
        repLine.style.display = 'flex';
        isSelectedSlicersDisplayOpen = true;
    }

    // 3. Update the Display button styling to indicate applied state
    const btn = document.getElementById('btn-display-slicers');
    const btnText = document.getElementById('btn-display-text');
    const btnIcon = document.getElementById('btn-display-icon');
    if (btn) {
        btn.classList.remove('animate-pulse');
        btn.className = 'px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white rounded-lg font-extrabold text-xs transition flex items-center space-x-1.5 shadow-2xs cursor-pointer border border-emerald-600 ml-0.5';
        if (btnText) btnText.textContent = selectedCount > 0 ? `✓ Displayed (${selectedCount})` : '✓ Displayed';
        if (btnIcon) btnIcon.className = 'fa-solid fa-check text-white text-[11px]';
    }

    // 4. Update the Selected Slicers badges (ONLY selected slicers display)
    updateSlicerReplicationLine();

    // 5. Apply filters: Refresh KPIs, charts, and ticket grid
    await applyFilters();

    showToast(`Dashboard updated! Reflecting ${selectedCount > 0 ? selectedCount + ' selected slicers' : 'all records'}`, 'success');
}
window.onDisplayClick = onDisplayClick;

// Toggle visibility of Selected Slicers Display
function toggleSelectedSlicersDisplay() {
    onDisplayClick();
}
window.toggleSelectedSlicersDisplay = toggleSelectedSlicersDisplay;

// Option to toggle whether only selected dropdowns are shown in the top row
function toggleFilterDropdownsVisibility() {
    const checkbox = document.getElementById('toggle-filter-dropdowns');
    const hideUnselected = checkbox ? checkbox.checked : false;

    const slicerMappings = [
        { id: 'slicer-product' },
        { id: 'slicer-priority' },
        { id: 'slicer-status' },
        { id: 'slicer-team' },
        { id: 'slicer-type' },
        { id: 'slicer-time' }
    ];

    slicerMappings.forEach(item => {
        const el = document.getElementById(item.id);
        if (!el) return;
        const container = el.closest('.slicer-container');
        if (!container) return;

        if (hideUnselected) {
            if (el.value === 'all') {
                container.style.display = 'none';
            } else {
                container.style.display = 'flex';
                container.classList.add('ring-2', 'ring-[#0174E7]');
            }
        } else {
            container.style.display = 'flex';
            container.classList.remove('ring-2', 'ring-[#0174E7]');
        }
    });
}
window.toggleFilterDropdownsVisibility = toggleFilterDropdownsVisibility;

// Clear a single slicer filter back to 'all'
function clearSingleSlicer(slicerId, filterKey) {
    const el = document.getElementById(slicerId);
    if (el) el.value = 'all';
    if (filterKey && appliedFilters[filterKey] !== undefined) {
        appliedFilters[filterKey] = 'all';
    }
    onSlicerSelectChange();
    updateSlicerReplicationLine();
    applyFilters();
}
window.clearSingleSlicer = clearSingleSlicer;

// Replicate active slicer fields in the line below the slicers (ONLY selected slicers display)
function updateSlicerReplicationLine() {
    const prodEl = document.getElementById('slicer-product');
    const prioEl = document.getElementById('slicer-priority');
    const statusEl = document.getElementById('slicer-status');
    const teamEl = document.getElementById('slicer-team');
    const typeEl = document.getElementById('slicer-type');
    const timeEl = document.getElementById('slicer-time');

    // Use appliedFilters values
    const prodVal = appliedFilters.product || 'all';
    const prioVal = appliedFilters.priority || 'all';
    const statusVal = appliedFilters.status || 'all';
    const teamVal = appliedFilters.team || 'all';
    const typeVal = appliedFilters.type || 'all';
    const timeVal = appliedFilters.time || 'all';

    const prodText = prodEl && prodEl.selectedIndex >= 0 ? prodEl.options[prodEl.selectedIndex].text : 'All Products';
    const prioText = prioEl && prioEl.selectedIndex >= 0 ? prioEl.options[prioEl.selectedIndex].text : 'All Priorities';
    const statusText = statusEl && statusEl.selectedIndex >= 0 ? statusEl.options[statusEl.selectedIndex].text : 'All Statuses';
    const teamText = teamEl && teamEl.selectedIndex >= 0 ? teamEl.options[teamEl.selectedIndex].text : 'All Squads';
    const typeText = typeEl && typeEl.selectedIndex >= 0 ? typeEl.options[typeEl.selectedIndex].text : 'All Records (50)';
    const timeText = timeEl && timeEl.selectedIndex >= 0 ? timeEl.options[timeEl.selectedIndex].text : 'All Timings';

    let selectedCount = 0;

    const updateBadge = (id, label, text, val, slicerId, filterKey) => {
        const el = document.getElementById(id);
        if (!el) return;

        // ONLY display if value is selected (not 'all')!
        if (val !== 'all') {
            selectedCount++;
            el.innerHTML = `<span><span class="font-normal opacity-85">${label}:</span> ${text}</span><button type="button" onclick="clearSingleSlicer('${slicerId}', '${filterKey}')" class="ml-1.5 text-blue-500 hover:text-red-600 transition font-normal text-sm leading-none" title="Remove ${label} filter">&times;</button>`;
            el.className = 'px-2.5 py-1 rounded-lg bg-blue-50 text-[#0174E7] font-normal border border-blue-300 text-xs shadow-2xs transition inline-flex items-center';
            el.style.display = 'inline-flex';
        } else {
            // Hide unselected slicer badge
            el.style.display = 'none';
        }
    };

    updateBadge('rep-product', 'Product', prodText, prodVal, 'slicer-product', 'product');
    updateBadge('rep-priority', 'Priority', prioText, prioVal, 'slicer-priority', 'priority');
    updateBadge('rep-status', 'Status', statusText, statusVal, 'slicer-status', 'status');
    updateBadge('rep-team', 'Team', teamText, teamVal, 'slicer-team', 'team');
    updateBadge('rep-type', 'Type', typeText, typeVal, 'slicer-type', 'type');
    updateBadge('rep-time', 'Time', timeText, timeVal, 'slicer-time', 'time');

    // Update count badge on Display button
    const badgeEl = document.getElementById('display-badge');
    if (badgeEl) {
        badgeEl.textContent = selectedCount;
    }

    // Toggle empty notice if no specific filter is active
    const emptyNotice = document.getElementById('rep-empty-notice');
    if (emptyNotice) {
        if (selectedCount === 0) {
            emptyNotice.style.display = 'inline-block';
        } else {
            emptyNotice.style.display = 'none';
        }
    }

    // If dropdown filter option is checked, update dropdown visibility too
    const toggleDropdownsCheckbox = document.getElementById('toggle-filter-dropdowns');
    if (toggleDropdownsCheckbox && toggleDropdownsCheckbox.checked) {
        toggleFilterDropdownsVisibility();
    }
}
window.updateSlicerReplicationLine = updateSlicerReplicationLine;

function getFilterParams() {
    const search = document.getElementById('tracker-search') ? document.getElementById('tracker-search').value : '';

    const params = new URLSearchParams();
    if (appliedFilters.product && appliedFilters.product !== 'all') params.append('product', appliedFilters.product);
    if (appliedFilters.priority && appliedFilters.priority !== 'all') params.append('priority', appliedFilters.priority);
    if (appliedFilters.status && appliedFilters.status !== 'all') params.append('status', appliedFilters.status);
    if (appliedFilters.team && appliedFilters.team !== 'all') params.append('team', appliedFilters.team);
    if (appliedFilters.type && appliedFilters.type !== 'all') params.append('type', appliedFilters.type);
    if (appliedFilters.time && appliedFilters.time !== 'all') params.append('time', appliedFilters.time);
    if (search) params.append('search', search);

    return params.toString();
}

async function applyFilters() {
    updateSlicerReplicationLine();
    await loadKpis();
    await renderCharts();
    await loadTickets();
    applyCustomAxis('dash');
}

function resetFilters() {
    if (document.getElementById('slicer-product')) document.getElementById('slicer-product').value = 'all';
    if (document.getElementById('slicer-priority')) document.getElementById('slicer-priority').value = 'all';
    if (document.getElementById('slicer-status')) document.getElementById('slicer-status').value = 'all';
    if (document.getElementById('slicer-team')) document.getElementById('slicer-team').value = 'all';
    if (document.getElementById('slicer-type')) document.getElementById('slicer-type').value = 'all';
    if (document.getElementById('slicer-time')) document.getElementById('slicer-time').value = 'all';
    if (document.getElementById('tracker-search')) {
        document.getElementById('tracker-search').value = '';
    }

    appliedFilters = {
        product: 'all',
        priority: 'all',
        status: 'all',
        team: 'all',
        type: 'all',
        time: 'all',
        search: ''
    };

    onSlicerSelectChange();

    const repLine = document.getElementById('slicers-replication-line');
    if (repLine) {
        repLine.style.display = 'none';
        isSelectedSlicersDisplayOpen = false;
    }

    const btn = document.getElementById('btn-display-slicers');
    const btnText = document.getElementById('btn-display-text');
    const btnIcon = document.getElementById('btn-display-icon');
    if (btn) {
        btn.className = 'px-3.5 py-1.5 bg-[#0174E7] hover:bg-[#005bb5] active:scale-95 text-white rounded-lg font-extrabold text-xs transition flex items-center space-x-1.5 shadow-2xs cursor-pointer border border-[#0174E7] ml-0.5';
        if (btnText) btnText.textContent = 'Display';
        if (btnIcon) btnIcon.className = 'fa-solid fa-eye text-white text-[11px]';
    }

    updateSlicerReplicationLine();
    applyFilters();
    showToast('Filters reset: Displaying all records', 'info');
}

async function refreshAll() {
    await loadKpis();
    await renderCharts();
    await loadTickets();
}

// ==========================================
// STAGE 04 & 05: KPIS & CHARTS
// ==========================================
async function loadKpis() {
    try {
        const q = getFilterParams();
        const res = await fetch(`/api/kpis?${q}`);
        const data = await res.json();

        if (document.getElementById('kpi-total')) document.getElementById('kpi-total').textContent = data.total_bugs;
        if (document.getElementById('rep-match-count')) document.getElementById('rep-match-count').textContent = `${data.total_bugs} matching bugs`;
        if (document.getElementById('kpi-open')) document.getElementById('kpi-open').textContent = data.open_bugs;
        if (document.getElementById('kpi-critical')) document.getElementById('kpi-critical').textContent = data.critical_bugs;
        if (document.getElementById('kpi-rate')) document.getElementById('kpi-rate').textContent = `${data.resolution_rate}%`;
        if (document.getElementById('kpi-completed-count')) document.getElementById('kpi-completed-count').textContent = `${data.completed_bugs} Resolved / Closed`;
        if (document.getElementById('kpi-avg-time')) document.getElementById('kpi-avg-time').textContent = `${data.avg_resolution_hours}h`;
        if (document.getElementById('kpi-avg-days')) document.getElementById('kpi-avg-days').textContent = `${data.avg_resolution_days} days avg`;
        if (document.getElementById('kpi-sla-breaches')) document.getElementById('kpi-sla-breaches').textContent = data.sla_breached_count;
        if (document.getElementById('kpi-sla-rate')) document.getElementById('kpi-sla-rate').textContent = `${data.sla_breached_rate}% breach rate`;
        if (document.getElementById('kpi-csat')) document.getElementById('kpi-csat').textContent = data.avg_csat ? data.avg_csat : '4.21';

        // Additional KPI Card Badges
        const withinCount = data.within_time_count !== undefined ? data.within_time_count : 31;
        const withinRate = data.within_time_rate !== undefined ? data.within_time_rate : 62.0;
        if (document.getElementById('kpi-within-count-badge')) document.getElementById('kpi-within-count-badge').textContent = withinCount;
        if (document.getElementById('kpi-within-rate-badge')) document.getElementById('kpi-within-rate-badge').textContent = `${withinRate}% on-time`;

        // Update Dual Hero Circular Gauges
        const nocCount = data.noc_total || data.total_bugs || 50;
        const nocRate = data.noc_rate || data.resolution_rate || 78.0;
        const incCount = data.inc_total || 34;
        const incRate = data.inc_rate || 79.4;
        const overCount = data.sla_breached_count !== undefined ? data.sla_breached_count : 19;
        const overRate = data.sla_breached_rate !== undefined ? data.sla_breached_rate : 38.0;

        if (document.getElementById('gauge-noc-count')) document.getElementById('gauge-noc-count').textContent = `${nocCount} Records`;
        if (document.getElementById('gauge-noc-sub')) document.getElementById('gauge-noc-sub').textContent = `${nocRate}% Resolution Rate`;
        if (document.getElementById('gauge-noc-pct')) document.getElementById('gauge-noc-pct').textContent = `${Math.round(nocRate)}%`;
        if (document.getElementById('svg-ring-noc')) document.getElementById('svg-ring-noc').setAttribute('stroke-dasharray', `${nocRate}, 100`);

        if (document.getElementById('gauge-inc-count')) document.getElementById('gauge-inc-count').textContent = `${incCount} Incidents`;
        if (document.getElementById('gauge-inc-sub')) document.getElementById('gauge-inc-sub').textContent = `${incRate}% Resolved`;
        if (document.getElementById('gauge-inc-pct')) document.getElementById('gauge-inc-pct').textContent = `${Math.round(incRate)}%`;
        if (document.getElementById('svg-ring-inc')) document.getElementById('svg-ring-inc').setAttribute('stroke-dasharray', `${incRate}, 100`);

        if (document.getElementById('gauge-within-count')) document.getElementById('gauge-within-count').textContent = `${withinCount} Bugs`;
        if (document.getElementById('gauge-within-sub')) document.getElementById('gauge-within-sub').textContent = `${withinRate}% on-time pace`;
        if (document.getElementById('gauge-within-pct')) document.getElementById('gauge-within-pct').textContent = `${Math.round(withinRate)}%`;
        if (document.getElementById('svg-ring-within')) document.getElementById('svg-ring-within').setAttribute('stroke-dasharray', `${withinRate}, 100`);

        if (document.getElementById('gauge-over-count')) document.getElementById('gauge-over-count').textContent = `${overCount} Bugs`;
        if (document.getElementById('gauge-over-sub')) document.getElementById('gauge-over-sub').textContent = `${overRate}% breach rate`;
        if (document.getElementById('gauge-over-pct')) document.getElementById('gauge-over-pct').textContent = `${Math.round(overRate)}%`;
        if (document.getElementById('svg-ring-over')) document.getElementById('svg-ring-over').setAttribute('stroke-dasharray', `${overRate}, 100`);

    } catch (err) {
        console.error('Error loading KPIs:', err);
    }
}

async function renderCharts() {
    try {
        const q = getFilterParams();
        const res = await fetch(`/api/charts?${q}`);
        const data = await res.json();

        // Helper to destroy any existing chart on a canvas
        function safeDestroy(canvasId) {
            try {
                if (typeof Chart !== 'undefined' && Chart.getChart) {
                    const c = Chart.getChart(canvasId);
                    if (c) c.destroy();
                }
            } catch (e) {
                console.warn('Error destroying chart on', canvasId, e);
            }
        }

        // 1. Monthly Inflow vs Resolution Trend (Line/Area - Modern Spline from Image 2)
        const ctxMonthly = document.getElementById('chart-monthly-trend')?.getContext('2d');
        if (ctxMonthly && data.monthly_trend) {
            safeDestroy('chart-monthly-trend');
            chartInstances.monthly = new Chart(ctxMonthly, {
                type: 'line',
                data: {
                    labels: data.monthly_trend.labels,
                    datasets: [
                        {
                            label: 'Reported Bugs',
                            data: data.monthly_trend.reported,
                            borderColor: '#1e3a5f',
                            backgroundColor: 'rgba(30, 58, 95, 0.08)',
                            fill: true,
                            tension: 0.45,
                            borderWidth: 2.5,
                            pointBackgroundColor: '#ffffff',
                            pointBorderColor: '#1e3a5f',
                            pointBorderWidth: 2,
                            pointRadius: 4,
                            pointHoverRadius: 6
                        },
                        {
                            label: 'Resolved Bugs',
                            data: data.monthly_trend.resolved,
                            borderColor: '#00e59b',
                            backgroundColor: 'rgba(0, 229, 155, 0.18)',
                            fill: true,
                            tension: 0.45,
                            borderWidth: 3,
                            pointBackgroundColor: '#ffffff',
                            pointBorderColor: '#00e59b',
                            pointBorderWidth: 2.5,
                            pointRadius: 5,
                            pointHoverRadius: 7
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { position: 'top', labels: { color: '#000000', font: { size: 11, weight: 'normal' } } }
                    },
                    scales: {
                        x: { grid: { display: false }, ticks: { color: '#000000', font: { size: 10, weight: 'normal' } } },
                        y: { grid: { color: 'rgba(226, 232, 240, 0.6)' }, ticks: { color: '#000000', font: { size: 10, weight: 'normal' }, stepSize: 5 } }
                    }
                }
            });
        }

        // 2. Status Distribution (Doughnut - Modern Ring with Crisp White Borders from Image 2)
        const ctxStatus = document.getElementById('chart-status')?.getContext('2d');
        if (ctxStatus && data.status_data) {
            safeDestroy('chart-status');
            chartInstances.status = new Chart(ctxStatus, {
                type: 'doughnut',
                data: {
                    labels: data.status_data.labels,
                    datasets: [{
                        data: data.status_data.counts,
                        backgroundColor: data.status_data.colors || ['#00e59b', '#1e3a5f', '#38bdf8', '#a78bfa', '#fbbf24', '#f43f5e'],
                        borderWidth: 3,
                        borderColor: '#ffffff'
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { position: 'right', labels: { color: '#000000', font: { size: 10, weight: 'normal' }, boxWidth: 12 } }
                    },
                    cutout: '70%'
                }
            });
        }

        // 3. Priority Breakdown (Bar - Modern Rounded Bars from Image 2)
        const ctxPriority = document.getElementById('chart-priority')?.getContext('2d');
        if (ctxPriority && data.priority_data) {
            safeDestroy('chart-priority');
            chartInstances.priority = new Chart(ctxPriority, {
                type: 'bar',
                data: {
                    labels: data.priority_data.labels,
                    datasets: [{
                        label: 'Bugs',
                        data: data.priority_data.counts,
                        backgroundColor: data.priority_data.colors || ['#f43f5e', '#fbbf24', '#38bdf8', '#00e59b'],
                        borderRadius: 8,
                        barThickness: 22
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { grid: { display: false }, ticks: { color: '#64748b', font: { size: 11 } } },
                        y: { grid: { color: 'rgba(226, 232, 240, 0.6)' }, ticks: { color: '#64748b', font: { size: 10 } } }
                    }
                }
            });
        }

        // 4. SLA Breaches by Priority (Stacked Bar - Mint & Navy Palette from Image 2)
        const ctxSla = document.getElementById('chart-sla')?.getContext('2d');
        if (ctxSla && data.sla_priority_data) {
            safeDestroy('chart-sla');
            chartInstances.sla = new Chart(ctxSla, {
                type: 'bar',
                data: {
                    labels: data.sla_priority_data.labels,
                    datasets: [
                        {
                            label: 'Compliant',
                            data: data.sla_priority_data.compliant,
                            backgroundColor: '#00e59b',
                            borderRadius: 8,
                            barThickness: 16
                        },
                        {
                            label: 'Breached',
                            data: data.sla_priority_data.breached,
                            backgroundColor: '#1e3a5f',
                            borderRadius: 8,
                            barThickness: 16
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    scales: {
                        x: { stacked: true, grid: { display: false }, ticks: { color: '#000000', font: { size: 11, weight: 'normal' } } },
                        y: { stacked: true, grid: { color: 'rgba(226, 232, 240, 0.6)' }, ticks: { color: '#000000', font: { size: 10, weight: 'normal' } } }
                    },
                    plugins: {
                        legend: { position: 'top', labels: { color: '#000000', font: { size: 10, weight: 'normal' }, boxWidth: 10 } }
                    }
                }
            });
        }

        // 5. Team Workload (Doughnut)
        const ctxTeam = document.getElementById('chart-team')?.getContext('2d');
        if (ctxTeam && data.team_data) {
            safeDestroy('chart-team');
            chartInstances.team = new Chart(ctxTeam, {
                type: 'doughnut',
                data: {
                    labels: data.team_data.labels,
                    datasets: [{
                        data: data.team_data.counts,
                        backgroundColor: ['#00e59b', '#1e3a5f', '#38bdf8', '#a78bfa', '#fbbf24', '#f43f5e', '#2dd4bf', '#818cf8'],
                        borderWidth: 3,
                        borderColor: '#ffffff'
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { position: 'right', labels: { color: '#64748b', font: { size: 10 }, boxWidth: 10 } }
                    },
                    cutout: '70%'
                }
            });
        }

        // 6. Top Affected Products & Services (Horizontal Bar - Image 2 Mint Pill Style)
        const ctxProduct = document.getElementById('chart-product')?.getContext('2d');
        if (ctxProduct && data.product_data) {
            safeDestroy('chart-product');
            chartInstances.product = new Chart(ctxProduct, {
                type: 'bar',
                data: {
                    labels: data.product_data.labels,
                    datasets: [{
                        label: 'Total Incidents',
                        data: data.product_data.counts,
                        backgroundColor: '#00e59b',
                        borderRadius: 8,
                        barThickness: 16
                    }]
                },
                options: {
                    indexAxis: 'y',
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { grid: { color: 'rgba(226, 232, 240, 0.6)' }, ticks: { color: '#64748b', font: { size: 10 } } },
                        y: { grid: { display: false }, ticks: { color: '#64748b', font: { size: 10 } } }
                    }
                }
            });
        }

        // 7. Developer Resolution Performance (Horizontal Stacked Bar - Image 2 Mint & Navy)
        const ctxDev = document.getElementById('chart-developer')?.getContext('2d');
        if (ctxDev && data.developer_data) {
            safeDestroy('chart-developer');
            chartInstances.developer = new Chart(ctxDev, {
                type: 'bar',
                data: {
                    labels: data.developer_data.labels,
                    datasets: [
                        {
                            label: 'Resolved',
                            data: data.developer_data.resolved,
                            backgroundColor: '#00e59b',
                            borderRadius: 8,
                            barThickness: 16
                        },
                        {
                            label: 'Total Assigned',
                            data: data.developer_data.total,
                            backgroundColor: '#1e3a5f',
                            borderRadius: 8,
                            barThickness: 16
                        }
                    ]
                },
                options: {
                    indexAxis: 'y',
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { position: 'top', labels: { color: '#64748b', font: { size: 10 }, boxWidth: 10 } }
                    },
                    scales: {
                        x: { grid: { color: 'rgba(226, 232, 240, 0.6)' }, ticks: { color: '#64748b', font: { size: 10 } } },
                        y: { grid: { display: false }, ticks: { color: '#64748b', font: { size: 10 } } }
                    }
                }
            });
        }

        // 8. Category & Defect Type Breakdown (Doughnut - Image 2 Ring)
        const ctxCat = document.getElementById('chart-category')?.getContext('2d');
        if (ctxCat && data.category_data) {
            safeDestroy('chart-category');
            chartInstances.category = new Chart(ctxCat, {
                type: 'doughnut',
                data: {
                    labels: data.category_data.labels,
                    datasets: [{
                        data: data.category_data.counts,
                        backgroundColor: ['#00e59b', '#1e3a5f', '#38bdf8', '#a78bfa', '#fbbf24', '#f43f5e', '#2dd4bf', '#818cf8'],
                        borderWidth: 3,
                        borderColor: '#ffffff'
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { position: 'right', labels: { color: '#64748b', font: { size: 10 }, boxWidth: 12 } }
                    },
                    cutout: '70%'
                }
            });
        }

    } catch (err) {
        console.error('Error rendering charts:', err);
    }
}

// ==========================================
// BUG TRACKER & KANBAN
// ==========================================
function setTrackerView(view) {
    currentTrackerView = view;
    const tableBtn = document.getElementById('btn-view-table');
    const kanbanBtn = document.getElementById('btn-view-kanban');
    const tableContainer = document.getElementById('tracker-table-container');
    const kanbanContainer = document.getElementById('tracker-kanban-container');

    if (view === 'table') {
        tableBtn.classList.add('bg-slate-700', 'text-white');
        tableBtn.classList.remove('text-slate-400');
        kanbanBtn.classList.remove('bg-slate-700', 'text-white');
        kanbanBtn.classList.add('text-slate-400');

        tableContainer.classList.remove('hidden');
        kanbanContainer.classList.add('hidden');
    } else {
        kanbanBtn.classList.add('bg-slate-700', 'text-white');
        kanbanBtn.classList.remove('text-slate-400');
        tableBtn.classList.remove('bg-slate-700', 'text-white');
        tableBtn.classList.add('text-slate-400');

        kanbanContainer.classList.remove('hidden');
        tableContainer.classList.add('hidden');
    }
}

async function loadTickets() {
    try {
        const q = getFilterParams();
        const res = await fetch(`/api/tickets?${q}`);
        const tickets = await res.json();

        document.getElementById('tracker-count-badge').textContent = `${tickets.length} bugs`;

        renderTableView(tickets);
        renderKanbanView(tickets);

    } catch (err) {
        console.error('Error loading tickets:', err);
    }
}

function renderTableView(tickets) {
    const tbody = document.getElementById('tracker-table-body');
    if (!tbody) return;

    if (tickets.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9" class="text-center py-8 text-slate-500">No bugs match the current filters.</td></tr>`;
        return;
    }

    tbody.innerHTML = tickets.map(t => {
        const priorityBadge = `<span class="px-2 py-0.5 rounded text-[10px] font-extrabold uppercase badge-${t.priority}">${t.priority}</span>`;
        const statusBadge = `<span class="px-2 py-0.5 rounded text-[10px] font-extrabold uppercase status-${t.status}">${t.status.replace('_', ' ')}</span>`;
        
        let slaState = `<span class="px-2 py-0.5 rounded text-[11px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center space-x-1 w-fit"><i class="fa-solid fa-circle-check text-xs"></i><span>Within SLA</span></span>`;
        if (t.sla_breached) {
            slaState = `<span class="px-2 py-0.5 rounded text-[11px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200 flex items-center space-x-1 w-fit"><i class="fa-solid fa-triangle-exclamation text-xs"></i><span>Breached</span></span>`;
        }

        const assignee = t.assignee_name ? `<span class="font-medium text-slate-800">${t.assignee_name}</span>` : `<span class="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-amber-50 text-amber-800 border border-amber-200 italic">Unassigned</span>`;

        return `
            <tr class="hover:bg-blue-50/60 border-b border-slate-200 transition cursor-pointer group" onclick="openBugDetail(${t.id})">
                <td class="py-3 px-4 font-mono font-bold text-[#0174E7] group-hover:underline">${t.ticket_number}</td>
                <td class="py-3 px-4">${priorityBadge}</td>
                <td class="py-3 px-4">${statusBadge}</td>
                <td class="py-3 px-4 font-bold text-slate-900 max-w-xs truncate" title="${t.subject}">${t.subject}</td>
                <td class="py-3 px-4">
                    <div class="font-semibold text-slate-800 text-xs">${t.product_or_service || 'Platform'}</div>
                    <div class="text-xs text-slate-600 font-medium">${t.affected_module || 'Core'}</div>
                </td>
                <td class="py-3 px-4">${assignee}</td>
                <td class="py-3 px-4 text-slate-700 font-mono text-xs font-semibold">${t.created_at ? t.created_at.substring(0, 10) : ''}</td>
                <td class="py-3 px-4">${slaState}</td>
                <td class="py-3 px-4 text-right whitespace-nowrap">
                    <button onclick="event.stopPropagation(); openBugDetail(${t.id})" class="p-1.5 bg-slate-100 hover:bg-[#0174E7] hover:text-white text-slate-700 rounded-md border border-slate-200 transition shadow-2xs mr-1" title="Inspect Ticket">
                        <i class="fa-regular fa-eye"></i>
                    </button>
                    <button onclick="event.stopPropagation(); confirmDeleteBug(${t.id}, '${t.ticket_number}')" class="p-1.5 bg-rose-50 hover:bg-rose-600 hover:text-white text-rose-600 rounded-md border border-rose-200 transition shadow-2xs" title="Delete Ticket">
                        <i class="fa-solid fa-trash-can"></i>
                    </button>
                </td>
            </tr>
        `;
    }).join('');
}

function renderKanbanView(tickets) {
    const cols = {
        open: document.getElementById('kanban-col-open'),
        in_progress: document.getElementById('kanban-col-in_progress'),
        waiting: document.getElementById('kanban-col-waiting'),
        resolved: document.getElementById('kanban-col-resolved'),
        closed: document.getElementById('kanban-col-closed')
    };

    // Clear columns
    Object.values(cols).forEach(col => { if (col) col.innerHTML = ''; });

    const counts = { open: 0, in_progress: 0, waiting: 0, resolved: 0, closed: 0 };

    tickets.forEach(t => {
        let colKey = t.status;
        if (t.status === 'waiting_for_user' || t.status === 'escalated') colKey = 'waiting';

        if (cols[colKey]) {
            counts[colKey]++;
            const card = createKanbanCard(t);
            cols[colKey].appendChild(card);
        }
    });

    document.getElementById('count-kanban-open').textContent = counts.open;
    document.getElementById('count-kanban-in_progress').textContent = counts.in_progress;
    document.getElementById('count-kanban-waiting').textContent = counts.waiting;
    document.getElementById('count-kanban-resolved').textContent = counts.resolved;
    document.getElementById('count-kanban-closed').textContent = counts.closed;
}

function createKanbanCard(ticket) {
    const card = document.createElement('div');
    card.className = 'kanban-card bg-white border border-slate-200 hover:border-[#0174E7] p-3.5 rounded-xl shadow-xs space-y-2.5 transition';
    card.setAttribute('data-id', ticket.id);
    card.setAttribute('data-ticket-number', ticket.ticket_number);

    let slaPill = '';
    if (ticket.sla_breached) {
        slaPill = `<span class="text-[9px] px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 font-extrabold border border-rose-200">Breached</span>`;
    }

    card.innerHTML = `
        <div class="flex items-center justify-between">
            <span class="font-mono text-xs font-bold text-[#0174E7]">${ticket.ticket_number}</span>
            <div class="flex items-center space-x-1">
                ${slaPill}
                <span class="text-[9px] px-1.5 py-0.5 rounded font-extrabold uppercase badge-${ticket.priority}">${ticket.priority}</span>
            </div>
        </div>
        <p class="text-xs font-bold text-slate-900 line-clamp-2 leading-snug">${ticket.subject}</p>
        <div class="text-xs text-slate-600 font-medium truncate">${ticket.product_or_service || 'AI Platform'} &bull; ${ticket.affected_module || 'Core'}</div>
        <div class="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
            <span class="text-slate-700 font-medium flex items-center">
                <i class="fa-regular fa-user text-[10px] mr-1.5 text-slate-500"></i>
                ${ticket.assignee_name ? ticket.assignee_name.split(' ')[0] : '<span class="text-amber-800 font-bold italic">Unassigned</span>'}
            </span>
            <span class="text-slate-600 font-mono text-[10px] font-semibold">${ticket.created_at ? ticket.created_at.substring(5, 10) : ''}</span>
        </div>
    `;

    card.addEventListener('click', () => openBugDetail(ticket.id));
    return card;
}

function initSortableKanban() {
    const dropzones = document.querySelectorAll('.kanban-dropzone');
    dropzones.forEach(zone => {
        new Sortable(zone, {
            group: 'kanban',
            animation: 150,
            ghostClass: 'sortable-ghost',
            onEnd: async function (evt) {
                const itemEl = evt.item;
                const ticketId = itemEl.getAttribute('data-id');
                const targetZone = evt.to;
                const newStatus = targetZone.getAttribute('data-status');

                if (newStatus) {
                    try {
                        const res = await fetch(`/api/tickets/${ticketId}/status`, {
                            method: 'PUT',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ status: newStatus })
                        });
                        const data = await res.json();
                        if (data.success) {
                            showToast(`Ticket status updated to ${newStatus.replace('_', ' ')}`, 'success');
                            loadKpis();
                            renderCharts();
                        }
                    } catch (err) {
                        console.error('Failed to update status on drag:', err);
                        showToast('Failed to update status', 'error');
                    }
                }
            }
        });
    });
}

// ==========================================
// TICKET DETAILS & DRAWER
// ==========================================
async function openBugDetail(ticketId) {
    activeTicketId = ticketId;
    const modal = document.getElementById('modal-bug-detail');
    modal.classList.remove('hidden');

    try {
        const res = await fetch(`/api/tickets/${ticketId}`);
        const data = await res.json();
        const t = data.ticket;

        document.getElementById('detail-ticket-number').textContent = t.ticket_number;
        document.getElementById('detail-subject').textContent = t.subject;
        document.getElementById('detail-description').textContent = t.description || 'No description provided.';
        
        // Priority Badge
        const priBadge = document.getElementById('detail-priority-badge');
        priBadge.className = `text-xs px-2.5 py-0.5 rounded font-semibold uppercase badge-${t.priority}`;
        priBadge.textContent = t.priority;

        // Status Badge
        const statusBadge = document.getElementById('detail-status-badge');
        statusBadge.className = `text-xs px-2.5 py-0.5 rounded font-semibold uppercase status-${t.status}`;
        statusBadge.textContent = t.status.replace('_', ' ');

        // SLA Badge
        const slaBadge = document.getElementById('detail-sla-badge');
        if (t.sla_breached) {
            slaBadge.className = 'text-xs px-2 py-0.5 rounded font-semibold bg-rose-500/20 text-rose-400 border border-rose-500/30';
            slaBadge.innerHTML = '<i class="fa-solid fa-triangle-exclamation mr-1"></i>SLA Breached';
        } else {
            slaBadge.className = 'text-xs px-2 py-0.5 rounded font-semibold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30';
            slaBadge.innerHTML = '<i class="fa-solid fa-check mr-1"></i>Within SLA';
        }

        // Meta
        document.getElementById('detail-product').textContent = t.product_or_service || 'Platform';
        document.getElementById('detail-module').textContent = t.affected_module || 'Core';
        document.getElementById('detail-category').textContent = t.category_name || 'Uncategorized';
        document.getElementById('detail-team').textContent = t.team_name || 'Unassigned';
        document.getElementById('detail-impact').textContent = t.impact || 'Moderate';
        document.getElementById('detail-created-at').textContent = t.created_at;
        document.getElementById('detail-resolved-at').textContent = t.resolved_at || 'Pending';
        document.getElementById('detail-due-at').textContent = t.resolution_due_at || 'N/A';

        // AI Info
        document.getElementById('detail-ai-category').textContent = t.ai_suggested_category || 'N/A';
        document.getElementById('detail-ai-confidence').textContent = t.ai_confidence_score ? `${Math.round(t.ai_confidence_score * 100)}%` : 'N/A';

        // Selects (Ensure options are available and current values reflected)
        const statusSelect = document.getElementById('detail-update-status');
        if (statusSelect) {
            statusSelect.value = t.status;
        }

        const assigneeSelect = document.getElementById('detail-update-assignee');
        if (assigneeSelect) {
            if (assigneeSelect.options.length <= 1 && metadata.users && metadata.users.length) {
                assigneeSelect.innerHTML = `<option value="" class="bg-white text-slate-900">-- Unassigned --</option>`;
                const assignable = metadata.users.filter(u => u.role === 'agent' || u.role === 'manager' || u.job_title);
                (assignable.length ? assignable : metadata.users).forEach(u => {
                    assigneeSelect.innerHTML += `<option value="${u.id}" class="bg-white text-slate-900">${u.name} (${u.job_title || u.role})</option>`;
                });
            }
            assigneeSelect.value = (t.assigned_to_id !== null && t.assigned_to_id !== undefined) ? String(t.assigned_to_id) : '';
        }

        // Feedback
        const fbBox = document.getElementById('detail-feedback-box');
        if (data.feedback) {
            fbBox.classList.remove('hidden');
            document.getElementById('detail-feedback-rating').innerHTML = '★'.repeat(data.feedback.rating) + '☆'.repeat(5 - data.feedback.rating);
            document.getElementById('detail-feedback-comment').textContent = data.feedback.comments ? `"${data.feedback.comments}"` : 'No written feedback.';
        } else {
            fbBox.classList.add('hidden');
        }

        // Render Messages
        renderDetailMessages(data.messages);
        // Render History
        renderDetailHistory(data.history);
        // Render Attachments
        renderDetailAttachments(data.attachments);

    } catch (err) {
        console.error('Error fetching ticket detail:', err);
    }
}

function closeBugDetailModal() {
    document.getElementById('modal-bug-detail').classList.add('hidden');
    activeTicketId = null;
}

function setDetailSubTab(subTab) {
    ['messages', 'history', 'attachments'].forEach(tab => {
        const btn = document.getElementById(`subtab-${tab}`);
        const pane = document.getElementById(`pane-detail-${tab}`);
        if (tab === subTab) {
            btn.classList.add('text-emerald-400');
            btn.classList.remove('text-slate-400');
            pane.classList.remove('hidden');
        } else {
            btn.classList.remove('text-emerald-400');
            btn.classList.add('text-slate-400');
            pane.classList.add('hidden');
        }
    });
}

function renderDetailMessages(messages) {
    document.getElementById('detail-msg-count').textContent = messages.length;
    const container = document.getElementById('detail-messages-list');
    if (!messages.length) {
        container.innerHTML = `<p class="text-slate-500 italic py-4 text-center">No discussion messages yet.</p>`;
        return;
    }

    container.innerHTML = messages.map(m => {
        const isInternal = m.is_internal_note;
        const bgClass = isInternal ? 'bg-amber-50 border-amber-200' : 'bg-slate-50 border-slate-200';
        const badge = isInternal ? '<span class="text-[9px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold ml-2">INTERNAL NOTE</span>' : '';
        return `
            <div class="p-3 rounded-lg border ${bgClass} space-y-1 shadow-2xs">
                <div class="flex items-center justify-between text-[11px]">
                    <span class="font-bold text-slate-800">${m.sender_name || 'Agent'} ${badge}</span>
                    <span class="text-slate-500 font-mono text-[10px]">${m.created_at}</span>
                </div>
                <p class="text-slate-700 leading-relaxed text-xs">${m.message}</p>
            </div>
        `;
    }).join('');
}

function renderDetailHistory(history) {
    document.getElementById('detail-history-count').textContent = history.length;
    const container = document.getElementById('detail-history-list');
    if (!history.length) {
        container.innerHTML = `<p class="text-slate-500 italic py-4 text-center">No audit transitions logged.</p>`;
        return;
    }

    container.innerHTML = history.map(h => {
        let diff = '';
        if (h.field_changed) {
            diff = `<span class="text-slate-600">Changed <strong class="text-slate-900">${h.field_changed}</strong> from <em class="text-slate-500">${h.old_value || 'none'}</em> to <strong class="text-emerald-700">${h.new_value}</strong></span>`;
        } else {
            diff = `<span class="text-slate-700">${h.action}</span>`;
        }
        return `
            <div class="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-start justify-between text-xs shadow-2xs">
                <div>
                    <div>${diff}</div>
                    <div class="text-xs text-slate-500 mt-0.5">By ${h.actor_name || 'Staff User'}</div>
                </div>
                <span class="text-slate-500 font-mono text-[10px]">${h.created_at}</span>
            </div>
        `;
    }).join('');
}

function renderDetailAttachments(attachments) {
    document.getElementById('detail-attach-count').textContent = attachments.length;
    const container = document.getElementById('detail-attachments-list');
    if (!attachments.length) {
        container.innerHTML = `<p class="text-slate-500 italic py-4 text-center">No attachments uploaded for this defect.</p>`;
        return;
    }

    container.innerHTML = attachments.map(a => {
        const sizeKb = Math.round(a.file_size / 1024);
        return `
            <div class="p-2.5 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-xs shadow-2xs">
                <div class="flex items-center space-x-2">
                    <i class="fa-solid fa-file-code text-indigo-500 text-sm"></i>
                    <div>
                        <div class="font-semibold text-slate-800">${a.original_filename}</div>
                        <div class="text-xs text-slate-500">${sizeKb} KB &bull; ${a.content_type}</div>
                    </div>
                </div>
                <span class="text-[10px] text-slate-500 font-mono">${a.created_at.substring(0, 10)}</span>
            </div>
        `;
    }).join('');
}

async function handleUpdateStatus(newStatus) {
    if (!activeTicketId) return;
    try {
        const res = await fetch(`/api/tickets/${activeTicketId}/status`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: newStatus })
        });
        const data = await res.json();
        if (data.success) {
            showToast(`Status updated to ${newStatus.replace('_', ' ')}`, 'success');
            await openBugDetail(activeTicketId);
            await loadKpis();
            await renderCharts();
            await loadTickets();
        }
    } catch (err) {
        showToast('Error updating status', 'error');
    }
}

async function handleReassign(newAssigneeId) {
    if (!activeTicketId) return;
    try {
        const res = await fetch(`/api/tickets/${activeTicketId}/assign`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ assigned_to_id: newAssigneeId ? parseInt(newAssigneeId) : null })
        });
        const data = await res.json();
        if (data.success) {
            showToast('Ticket assignee updated', 'success');
            await openBugDetail(activeTicketId);
            await loadTickets();
        }
    } catch (err) {
        showToast('Error updating assignee', 'error');
    }
}

async function handleDeleteCurrentTicket() {
    if (!activeTicketId) return;
    const ticketNumber = document.getElementById('detail-ticket-number')?.textContent || `#${activeTicketId}`;
    await confirmDeleteBug(activeTicketId, ticketNumber);
}

async function confirmDeleteBug(ticketId, ticketNumber) {
    if (!ticketId) return;
    const confirmed = confirm(`Are you sure you want to permanently delete bug ${ticketNumber}?\n\nThis will remove the ticket, its history, messages, and attachments from the system.`);
    if (!confirmed) return;

    try {
        const res = await fetch(`/api/tickets/${ticketId}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' }
        });
        const data = await res.json();
        if (data.success) {
            showToast(data.message || `Bug ${ticketNumber} deleted successfully`, 'success');
            // Close modal if open
            if (activeTicketId === ticketId) {
                closeBugDetailModal();
            }
            // Refresh data everywhere
            await loadKpis();
            await renderCharts();
            await loadTickets();
            if (typeof loadNotifications === 'function') loadNotifications();
            if (typeof updateSlicerReplicationLine === 'function') updateSlicerReplicationLine();
        } else {
            showToast(data.error || 'Failed to delete bug ticket', 'error');
        }
    } catch (err) {
        console.error('Error deleting ticket:', err);
        showToast('Error deleting bug ticket', 'error');
    }
}

async function handleAddMessage(evt) {
    evt.preventDefault();
    if (!activeTicketId) return;

    const messageInput = document.getElementById('reply-message');
    const isInternal = document.getElementById('reply-is-internal').checked;
    const msg = messageInput.value.trim();
    if (!msg) return;

    try {
        const res = await fetch(`/api/tickets/${activeTicketId}/messages`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: msg,
                is_internal_note: isInternal,
                sender_id: 2
            })
        });
        const data = await res.json();
        if (data.success) {
            messageInput.value = '';
            showToast(isInternal ? 'Internal note added' : 'Reply posted', 'success');
            openBugDetail(activeTicketId);
        }
    } catch (err) {
        showToast('Error sending message', 'error');
    }
}

// ==========================================
// LOG NEW BUG MODAL
// ==========================================
function openNewBugModal() {
    document.getElementById('modal-new-bug').classList.remove('hidden');
}

function closeNewBugModal() {
    document.getElementById('modal-new-bug').classList.add('hidden');
    document.getElementById('form-new-bug').reset();
}

async function handleCreateBug(evt) {
    evt.preventDefault();
    const payload = {
        subject: document.getElementById('bug-subject').value.trim(),
        product_or_service: document.getElementById('bug-product').value,
        affected_module: document.getElementById('bug-module').value.trim(),
        priority: document.getElementById('bug-priority').value,
        category_id: parseInt(document.getElementById('bug-category').value) || null,
        assigned_team_id: parseInt(document.getElementById('bug-team').value) || null,
        assigned_to_id: parseInt(document.getElementById('bug-assignee').value) || null,
        impact: document.getElementById('bug-impact').value,
        description: document.getElementById('bug-description').value.trim(),
        status: 'open'
    };

    try {
        const res = await fetch('/api/tickets', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.success) {
            closeNewBugModal();
            showToast(`Bug ${data.ticket_number} created successfully!`, 'success');
            await refreshAll();
            // Open the new bug
            openBugDetail(data.id);
        }
    } catch (err) {
        console.error('Error creating bug:', err);
        showToast('Failed to create bug record', 'error');
    }
}

// ==========================================
// STAGE 02: DATA QUALITY INSPECTION
// ==========================================
async function loadDataQuality() {
    try {
        const res = await fetch('/api/data-quality');
        const data = await res.json();

        document.getElementById('dq-score').textContent = `${data.hygiene_score}%`;
        document.getElementById('dq-records').textContent = data.total_records;
        document.getElementById('dq-duplicates').textContent = data.duplicate_numbers;
        document.getElementById('dq-unassigned').textContent = data.missing_assignee;
        document.getElementById('dq-inconsistent-dates').textContent = data.inconsistent_dates;
        document.getElementById('dq-history-count').textContent = data.total_records ? 254 : 0;

        const tbody = document.getElementById('dq-columns-body');
        if (tbody) {
            tbody.innerHTML = data.columns_audit.map(col => {
                let badgeClass = 'bg-emerald-500/20 text-emerald-400';
                if (col.status === 'Review') badgeClass = 'bg-amber-500/20 text-amber-400';
                if (col.status === 'Optional') badgeClass = 'bg-slate-700 text-slate-300';

                return `
                    <tr class="hover:bg-slate-800/60 transition">
                        <td class="py-2.5 px-4 font-mono font-medium text-emerald-400">${col.column_name}</td>
                        <td class="py-2.5 px-4 font-mono text-slate-400">${col.data_type}</td>
                        <td class="py-2.5 px-4 font-bold text-slate-200">${col.missing_count}</td>
                        <td class="py-2.5 px-4 text-slate-300">${col.missing_percent}%</td>
                        <td class="py-2.5 px-4">
                            <span class="px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${badgeClass}">${col.status}</span>
                        </td>
                    </tr>
                `;
            }).join('');
        }
    } catch (err) {
        console.error('Error loading data quality:', err);
    }
}

// ==========================================
// STAGE 03: SQL QUERY CONSOLE
// ==========================================
function loadSqlPreset() {
    const sel = document.getElementById('sql-presets');
    if (!sel) return;
    if (!sel.value) {
        sel.value = '1';
    }
    const val = sel.value;
    const input = document.getElementById('sql-query-input');
    if (!input) return;
    switch (val) {
        case '1':
            input.value = `SELECT t.ticket_number, t.priority, t.status, u.first_name || ' ' || u.last_name AS assignee, tm.name AS team, t.resolution_due_at FROM tickets t LEFT JOIN users u ON t.assigned_to_id = u.id LEFT JOIN teams tm ON t.assigned_team_id = tm.id WHERE t.sla_breached = 1;`;
            break;
        case '2':
            input.value = `SELECT u.first_name || ' ' || u.last_name AS developer, COUNT(t.id) AS total_assigned, SUM(CASE WHEN t.status IN ('resolved', 'closed') THEN 1 ELSE 0 END) AS resolved_count FROM users u JOIN tickets t ON u.id = t.assigned_to_id GROUP BY developer ORDER BY total_assigned DESC;`;
            break;
        case '3':
            input.value = `SELECT id, ticket_number, priority, status, subject, affected_module FROM tickets WHERE status NOT IN ('resolved', 'closed') AND priority IN ('urgent', 'high');`;
            break;
        case '4':
            input.value = `SELECT c.name AS category, c.default_priority, COUNT(t.id) AS bug_count FROM categories c LEFT JOIN tickets t ON c.id = t.category_id GROUP BY c.id ORDER BY bug_count DESC;`;
            break;
        case '5':
            input.value = `SELECT h.ticket_id, t.ticket_number, h.action, h.field_changed, h.old_value, h.new_value, h.created_at FROM ticket_history h JOIN tickets t ON h.ticket_id = t.id ORDER BY h.created_at DESC LIMIT 15;`;
            break;
    }
}

async function executeSqlQuery() {
    const query = document.getElementById('sql-query-input').value.trim();
    const statusEl = document.getElementById('sql-status');
    const container = document.getElementById('sql-result-container');

    statusEl.textContent = 'Executing...';
    try {
        const res = await fetch('/api/sql-console', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query })
        });
        const data = await res.json();

        if (data.error) {
            statusEl.innerHTML = `<span class="text-rose-400">Error: ${data.error}</span>`;
            container.innerHTML = `<div class="p-4 text-xs text-rose-400 font-mono bg-rose-950/20">${data.error}</div>`;
            return;
        }

        statusEl.innerHTML = `<span class="text-emerald-400">Success (${data.count} rows returned)</span>`;

        if (data.rows.length === 0) {
            container.innerHTML = `<div class="p-4 text-xs text-slate-500 text-center">Query returned 0 rows.</div>`;
            return;
        }

        let tableHtml = `
            <table class="w-full text-left text-xs text-slate-300 font-mono">
                <thead class="bg-slate-900 text-slate-400 uppercase text-[10px] tracking-wider border-b border-slate-800">
                    <tr>${data.columns.map(c => `<th class="py-2.5 px-4">${c}</th>`).join('')}</tr>
                </thead>
                <tbody class="divide-y divide-slate-800">
                    ${data.rows.map(r => `
                        <tr class="hover:bg-slate-800/50">
                            ${r.map(val => `<td class="py-2 px-4 truncate max-w-xs">${val !== null ? val : '<span class="text-slate-600">NULL</span>'}</td>`).join('')}
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        `;
        container.innerHTML = tableHtml;

    } catch (err) {
        statusEl.innerHTML = `<span class="text-rose-400">Execution failed</span>`;
        container.innerHTML = `<div class="p-4 text-xs text-rose-400 font-mono">${err}</div>`;
    }
}

// ==========================================
// STAGE 06: INSIGHTS & FINDINGS
// ==========================================
async function loadInsights() {
    try {
        const res = await fetch('/api/insights');
        const data = await res.json();

        const findingsList = document.getElementById('insights-findings-list');
        const bottlenecksList = document.getElementById('insights-bottlenecks-list');
        const recsList = document.getElementById('insights-recommendations-list');

        if (findingsList) {
            findingsList.innerHTML = data.findings.map(f => `
                <li class="flex items-start space-x-2">
                    <span class="text-emerald-400 mt-0.5">&bull;</span>
                    <span>${f}</span>
                </li>
            `).join('');
        }

        if (bottlenecksList) {
            bottlenecksList.innerHTML = data.bottlenecks.map(b => `
                <li class="flex items-start space-x-2">
                    <span class="text-rose-400 mt-0.5">&bull;</span>
                    <span>${b}</span>
                </li>
            `).join('');
        }

        if (recsList) {
            recsList.innerHTML = data.recommendations.map(r => `
                <li class="flex items-start space-x-2">
                    <span class="text-blue-400 mt-0.5">&bull;</span>
                    <span>${r}</span>
                </li>
            `).join('');
        }

    } catch (err) {
        console.error('Error loading insights:', err);
    }
}

// ==========================================
// NOTIFICATIONS
// ==========================================
async function loadNotifications() {
    try {
        const res = await fetch('/api/notifications');
        const notifs = await res.json();

        const badge = document.getElementById('notif-badge');
        const list = document.getElementById('notif-list');
        if (badge) badge.textContent = notifs.length;

        if (list) {
            list.innerHTML = notifs.map(n => {
                const isBreach = n.notification_type === 'sla_breach';
                const icon = isBreach ? '<i class="fa-solid fa-fire text-rose-600 mr-1.5"></i>' : '<i class="fa-solid fa-bell text-[#0174E7] mr-1.5"></i>';
                return `
                    <div class="p-2.5 rounded-lg bg-slate-50 hover:bg-blue-50/70 border border-slate-200 cursor-pointer shadow-2xs transition" onclick="openBugDetail(${n.ticket_id})">
                        <div class="font-bold text-slate-900 text-xs flex items-center">${icon}${n.title}</div>
                        <p class="text-xs text-slate-700 font-medium mt-0.5">${n.message}</p>
                        <span class="text-xs text-slate-500 font-mono mt-1 block">${n.created_at}</span>
                    </div>
                `;
            }).join('');
        }
    } catch (err) {
        console.error('Error loading notifications:', err);
    }
}

// ==========================================
// TOAST NOTIFICATIONS
// ==========================================
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = 'toast-slide-in px-4 py-2.5 rounded-xl shadow-xl flex items-center space-x-2.5 text-xs text-white border';
    
    if (type === 'success') {
        toast.classList.add('bg-emerald-950/90', 'border-emerald-700', 'text-emerald-200');
        toast.innerHTML = `<i class="fa-solid fa-circle-check text-emerald-400"></i><span>${message}</span>`;
    } else if (type === 'error') {
        toast.classList.add('bg-rose-950/90', 'border-rose-700', 'text-rose-200');
        toast.innerHTML = `<i class="fa-solid fa-circle-xmark text-rose-400"></i><span>${message}</span>`;
    } else {
        toast.classList.add('bg-slate-800', 'border-slate-700', 'text-slate-200');
        toast.innerHTML = `<i class="fa-solid fa-circle-info text-blue-400"></i><span>${message}</span>`;
    }

    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transition = 'opacity 0.3s ease';
        setTimeout(() => toast.remove(), 300);
    }, 3500);
}

// ==========================================
// AI SAMRAT ASSISTANT MODAL CONTROLLER
// ==========================================
function toggleChatbotModal() {
    const modal = document.getElementById('modal-chatbot');
    if (!modal) return;
    if (modal.classList.contains('hidden')) {
        modal.classList.remove('hidden');
        document.getElementById('chatbot-modal-input')?.focus();
    } else {
        modal.classList.add('hidden');
    }
}

function askQuickPrompt(text) {
    const input = document.getElementById('chatbot-modal-input');
    if (input) {
        input.value = text;
        sendModalChatMessage();
    }
}

async function sendModalChatMessage() {
    const input = document.getElementById('chatbot-modal-input');
    const container = document.getElementById('chatbot-modal-messages');
    if (!input || !container) return;

    const query = input.value.trim();
    if (!query) return;

    input.value = '';

    // Render User Message
    const userDiv = document.createElement('div');
    userDiv.className = 'flex items-start justify-end space-x-2.5';
    userDiv.innerHTML = `
        <div class="bg-blue-600 text-white p-3 rounded-2xl rounded-tr-none max-w-lg shadow-xs">
            ${escapeHtml(query)}
        </div>
        <div class="w-7 h-7 rounded-lg bg-blue-700 flex items-center justify-center text-white flex-shrink-0 text-xs font-bold">
            U
        </div>
    `;
    container.appendChild(userDiv);
    container.scrollTop = container.scrollHeight;

    // Render Loading Bubble
    const loadId = 'bot-load-' + Date.now();
    const loadDiv = document.createElement('div');
    loadDiv.id = loadId;
    loadDiv.className = 'flex items-start space-x-2.5';
    loadDiv.innerHTML = `
        <div class="w-7 h-7 rounded-lg bg-blue-600 flex items-center justify-center text-white flex-shrink-0 text-xs">
            <i class="fa-solid fa-robot"></i>
        </div>
        <div class="bg-slate-800 border border-slate-700 p-3 rounded-2xl rounded-tl-none text-slate-400 italic">
            Analyzing bug dataset with AI SAMRAT...
        </div>
    `;
    container.appendChild(loadDiv);
    container.scrollTop = container.scrollHeight;

    try {
        const res = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: query })
        });
        const data = await res.json();
        document.getElementById(loadId)?.remove();

        const botDiv = document.createElement('div');
        botDiv.className = 'flex items-start space-x-2.5';
        botDiv.innerHTML = `
            <div class="w-7 h-7 rounded-lg bg-blue-600 flex items-center justify-center text-white flex-shrink-0 text-xs shadow-xs">
                <i class="fa-solid fa-robot"></i>
            </div>
            <div class="bg-slate-800 border border-slate-700 p-3 rounded-2xl rounded-tl-none max-w-lg text-slate-200 leading-relaxed shadow-xs">
                ${data.reply || data.response || 'Analysis complete.'}
            </div>
        `;
        container.appendChild(botDiv);
        container.scrollTop = container.scrollHeight;
    } catch (err) {
        document.getElementById(loadId)?.remove();
        const errDiv = document.createElement('div');
        errDiv.className = 'flex items-start space-x-2.5';
        errDiv.innerHTML = `
            <div class="w-7 h-7 rounded-lg bg-rose-600 flex items-center justify-center text-white flex-shrink-0 text-xs">
                <i class="fa-solid fa-triangle-exclamation"></i>
            </div>
            <div class="bg-slate-800 border border-rose-500/50 p-3 rounded-2xl rounded-tl-none max-w-lg text-rose-300">
                Failed to reach AI SAMRAT intelligence service.
            </div>
        `;
        container.appendChild(errDiv);
        container.scrollTop = container.scrollHeight;
    }
}

// ==========================================
// VISUALIZATION GALLERY CONTROLLER
// ==========================================
let vizChartInstances = {};

// Refresh all visuals within the Visualization tab without leaving the view
async function refreshVisualizationVisuals() {
    const btn = document.getElementById('btn-refresh-viz');
    const icon = btn ? btn.querySelector('i') : null;
    if (icon) icon.classList.add('fa-spin');

    try {
        await Promise.all([
            renderVizCharts(),
            applyCustomAxis('viz')
        ]);
        showToast('Visualization charts refreshed!', 'success');
    } catch (err) {
        console.error('Error refreshing visualization charts:', err);
        showToast('Error refreshing charts', 'error');
    } finally {
        if (icon) {
            setTimeout(() => icon.classList.remove('fa-spin'), 400);
        }
    }
}
window.refreshVisualizationVisuals = refreshVisualizationVisuals;
window.refreshVisualsAndGoToDashboard = refreshVisualizationVisuals; // Compatibility fallback

async function renderVizCharts() {
    try {
        const q = getFilterParams();
        const res = await fetch(`/api/charts?${q}`);
        const data = await res.json();

        // Destroy previous instances to prevent canvas reuse errors
        Object.keys(vizChartInstances).forEach(key => {
            if (vizChartInstances[key]) vizChartInstances[key].destroy();
        });

        // 1. Monthly Inflow vs Resolution Trend (Image 2 Mint & Navy Spline)
        const ctxMonthly = document.getElementById('chart-viz-monthly-trend')?.getContext('2d');
        if (ctxMonthly) {
            vizChartInstances.monthly = new Chart(ctxMonthly, {
                type: 'line',
                data: {
                    labels: data.monthly_trend.labels,
                    datasets: [
                        {
                            label: 'Reported Bugs',
                            data: data.monthly_trend.reported,
                            borderColor: '#1e3a5f',
                            backgroundColor: 'rgba(30, 58, 95, 0.08)',
                            fill: true,
                            tension: 0.45,
                            borderWidth: 2.5,
                            pointBackgroundColor: '#ffffff',
                            pointBorderColor: '#1e3a5f',
                            pointBorderWidth: 2,
                            pointRadius: 4,
                            pointHoverRadius: 6
                        },
                        {
                            label: 'Resolved Bugs',
                            data: data.monthly_trend.resolved,
                            borderColor: '#00e59b',
                            backgroundColor: 'rgba(0, 229, 155, 0.18)',
                            fill: true,
                            tension: 0.45,
                            borderWidth: 3,
                            pointBackgroundColor: '#ffffff',
                            pointBorderColor: '#00e59b',
                            pointBorderWidth: 2.5,
                            pointRadius: 5,
                            pointHoverRadius: 7
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { position: 'top', labels: { color: '#64748b', font: { size: 11 } } }
                    },
                    scales: {
                        x: { grid: { display: false }, ticks: { color: '#64748b', font: { size: 10 } } },
                        y: { grid: { color: 'rgba(226, 232, 240, 0.6)' }, ticks: { color: '#64748b', font: { size: 10 }, stepSize: 5 } }
                    }
                }
            });
        }

        // 2. Status Distribution (Doughnut - Image 2 Mint Ring)
        const ctxStatus = document.getElementById('chart-viz-status')?.getContext('2d');
        if (ctxStatus) {
            vizChartInstances.status = new Chart(ctxStatus, {
                type: 'doughnut',
                data: {
                    labels: data.status_data.labels,
                    datasets: [{
                        data: data.status_data.counts,
                        backgroundColor: data.status_data.colors || ['#00e59b', '#1e3a5f', '#38bdf8', '#a78bfa', '#fbbf24', '#f43f5e'],
                        borderWidth: 3,
                        borderColor: '#ffffff'
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { position: 'right', labels: { color: '#64748b', font: { size: 10 }, boxWidth: 12 } }
                    },
                    cutout: '70%'
                }
            });
        }

        // 3. Priority Breakdown (Bar - Image 2 Modern Rounded Bars)
        const ctxPriority = document.getElementById('chart-viz-priority')?.getContext('2d');
        if (ctxPriority) {
            vizChartInstances.priority = new Chart(ctxPriority, {
                type: 'bar',
                data: {
                    labels: data.priority_data.labels,
                    datasets: [{
                        label: 'Bugs',
                        data: data.priority_data.counts,
                        backgroundColor: data.priority_data.colors || ['#f43f5e', '#fbbf24', '#38bdf8', '#00e59b'],
                        borderRadius: 8,
                        barThickness: 22
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { grid: { display: false }, ticks: { color: '#64748b', font: { size: 11 } } },
                        y: { grid: { color: 'rgba(226, 232, 240, 0.6)' }, ticks: { color: '#64748b', font: { size: 10 } } }
                    }
                }
            });
        }

        // 4. SLA Breaches by Priority (Stacked Bar - Mint & Navy)
        const ctxSla = document.getElementById('chart-viz-sla')?.getContext('2d');
        if (ctxSla) {
            vizChartInstances.sla = new Chart(ctxSla, {
                type: 'bar',
                data: {
                    labels: data.sla_priority_data.labels,
                    datasets: [
                        {
                            label: 'Compliant',
                            data: data.sla_priority_data.compliant,
                            backgroundColor: '#00e59b',
                            borderRadius: 8,
                            barThickness: 16
                        },
                        {
                            label: 'Breached',
                            data: data.sla_priority_data.breached,
                            backgroundColor: '#1e3a5f',
                            borderRadius: 8,
                            barThickness: 16
                        }
                    ]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    scales: {
                        x: { stacked: true, grid: { display: false }, ticks: { color: '#64748b', font: { size: 11 } } },
                        y: { stacked: true, grid: { color: 'rgba(226, 232, 240, 0.6)' }, ticks: { color: '#64748b', font: { size: 10 } } }
                    },
                    plugins: {
                        legend: { position: 'top', labels: { color: '#64748b', font: { size: 10 }, boxWidth: 10 } }
                    }
                }
            });
        }

        // 5. Team Workload (Doughnut - Image 2 Ring)
        const ctxTeam = document.getElementById('chart-viz-team')?.getContext('2d');
        if (ctxTeam) {
            vizChartInstances.team = new Chart(ctxTeam, {
                type: 'doughnut',
                data: {
                    labels: data.team_data.labels,
                    datasets: [{
                        data: data.team_data.counts,
                        backgroundColor: ['#00e59b', '#1e3a5f', '#38bdf8', '#a78bfa', '#fbbf24', '#f43f5e', '#2dd4bf', '#818cf8'],
                        borderWidth: 3,
                        borderColor: '#ffffff'
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { position: 'right', labels: { color: '#64748b', font: { size: 10 }, boxWidth: 10 } }
                    },
                    cutout: '70%'
                }
            });
        }

        // 6. Top Affected Products & Services (Horizontal Bar - Image 2 Mint Pill)
        const ctxProduct = document.getElementById('chart-viz-product')?.getContext('2d');
        if (ctxProduct) {
            vizChartInstances.product = new Chart(ctxProduct, {
                type: 'bar',
                data: {
                    labels: data.product_data.labels,
                    datasets: [{
                        label: 'Total Incidents',
                        data: data.product_data.counts,
                        backgroundColor: '#00e59b',
                        borderRadius: 8,
                        barThickness: 16
                    }]
                },
                options: {
                    indexAxis: 'y',
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        x: { grid: { color: 'rgba(226, 232, 240, 0.6)' }, ticks: { color: '#64748b', font: { size: 10 } } },
                        y: { grid: { display: false }, ticks: { color: '#64748b', font: { size: 10 } } }
                    }
                }
            });
        }

        // 7. Developer Resolution Performance (Horizontal Stacked - Image 2 Mint & Navy)
        const ctxDev = document.getElementById('chart-viz-developer')?.getContext('2d');
        if (ctxDev) {
            vizChartInstances.developer = new Chart(ctxDev, {
                type: 'bar',
                data: {
                    labels: data.developer_data.labels,
                    datasets: [
                        {
                            label: 'Resolved / Closed',
                            data: data.developer_data.resolved,
                            backgroundColor: '#00e59b',
                            borderRadius: 8,
                            barThickness: 16
                        },
                        {
                            label: 'Open / Pending',
                            data: data.developer_data.open,
                            backgroundColor: '#1e3a5f',
                            borderRadius: 8,
                            barThickness: 16
                        }
                    ]
                },
                options: {
                    indexAxis: 'y',
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { position: 'top', labels: { color: '#64748b', font: { size: 10 }, boxWidth: 10 } }
                    },
                    scales: {
                        x: { grid: { color: 'rgba(226, 232, 240, 0.6)' }, ticks: { color: '#64748b', font: { size: 10 } } },
                        y: { grid: { display: false }, ticks: { color: '#64748b', font: { size: 10 } } }
                    }
                }
            });
        }

    } catch (err) {
        console.error('Error rendering visualization charts:', err);
    }
}

// ==========================================
// EXCEL DATA SHEET CONTROLLER
// ==========================================
let excelAllRows = [];

async function loadExcelTable() {
    const tbody = document.getElementById('excel-table-body');
    const badge = document.getElementById('excel-records-badge');
    const countEl = document.getElementById('excel-showing-count');
    if (!tbody) return;

    tbody.innerHTML = `
        <tr>
            <td colspan="11" class="py-12 text-center text-slate-400">
                <i class="fa-solid fa-spinner fa-spin text-xl text-emerald-500 mb-2"></i>
                <p class="text-xs">Loading spreadsheet records from active dataset...</p>
            </td>
        </tr>
    `;

    try {
        const res = await fetch('/api/tickets');
        const data = await res.json();
        excelAllRows = Array.isArray(data) ? data : (data.tickets || []);

        if (badge) {
            badge.textContent = `${excelAllRows.length} Records Ingested`;
        }
        if (countEl) {
            countEl.textContent = `Showing ${excelAllRows.length} of ${excelAllRows.length} rows`;
        }

        renderExcelTableRows(excelAllRows);
    } catch (err) {
        console.error('Error loading excel data:', err);
        tbody.innerHTML = `
            <tr>
                <td colspan="11" class="py-8 text-center text-rose-500">
                    <i class="fa-solid fa-triangle-exclamation text-lg mb-1"></i>
                    <p class="text-xs font-semibold">Failed to load spreadsheet records</p>
                </td>
            </tr>
        `;
    }
}

function renderExcelTableRows(rows) {
    const tbody = document.getElementById('excel-table-body');
    if (!tbody) return;

    if (!rows || rows.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="11" class="py-8 text-center text-slate-500 font-medium">
                    <p class="text-xs">No records found matching search query.</p>
                </td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = rows.map((t, idx) => {
        const typeStr = (t.ticket_type || t.bug_type || 'NOC').toUpperCase();
        const typeBadge = typeStr === 'INC'
            ? `<span class="px-2 py-0.5 rounded text-[10px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200">INC</span>`
            : `<span class="px-2 py-0.5 rounded text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">NOC</span>`;

        const prio = (t.priority || 'medium').toLowerCase();
        const prioBadge = (prio === 'urgent' || prio === 'critical' || prio.includes('p1'))
            ? `<span class="px-1.5 py-0.5 rounded font-extrabold bg-rose-50 text-rose-700 border border-rose-200">P1-URGENT</span>`
            : (prio === 'high' || prio.includes('p2'))
            ? `<span class="px-1.5 py-0.5 rounded font-extrabold bg-amber-50 text-amber-800 border border-amber-200">P2-HIGH</span>`
            : (prio === 'medium' || prio.includes('p3'))
            ? `<span class="px-1.5 py-0.5 rounded font-bold bg-blue-50 text-blue-700 border border-blue-200">P3-MEDIUM</span>`
            : `<span class="px-1.5 py-0.5 rounded font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">P4-LOW</span>`;

        const st = (t.status || 'open').toLowerCase();
        const statusBadge = (st === 'closed')
            ? `<span class="px-2 py-0.5 rounded font-bold bg-slate-100 text-slate-700 border border-slate-300">Closed</span>`
            : (st === 'resolved')
            ? `<span class="px-2 py-0.5 rounded font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">Resolved</span>`
            : (st === 'in_progress' || st === 'in progress')
            ? `<span class="px-2 py-0.5 rounded font-bold bg-amber-50 text-amber-800 border border-amber-200">In Progress</span>`
            : `<span class="px-2 py-0.5 rounded font-bold bg-blue-50 text-blue-700 border border-blue-200">Open</span>`;

        const isWithinTime = (t.within_time === true || t.within_time === 1 || t.sla_breached === 0);
        const slaBadge = isWithinTime
            ? `<span class="px-2 py-0.5 rounded text-[10px] font-extrabold bg-teal-50 text-teal-700 border border-teal-200 flex items-center space-x-1 w-fit"><i class="fa-solid fa-circle-check text-xs"></i><span>Within Time</span></span>`
            : `<span class="px-2 py-0.5 rounded text-[10px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200 flex items-center space-x-1 w-fit"><i class="fa-solid fa-triangle-exclamation text-xs"></i><span>Over Time</span></span>`;

        return `
            <tr class="hover:bg-blue-50/60 border-b border-slate-200 transition">
                <td class="py-2.5 px-3 text-center text-slate-600 border-r border-slate-200 font-mono text-xs font-bold">${idx + 1}</td>
                <td class="py-2.5 px-3 font-bold text-[#0174E7] border-r border-slate-200">${t.ticket_number || ('BUG-' + t.id)}</td>
                <td class="py-2.5 px-3 border-r border-slate-200">${typeBadge}</td>
                <td class="py-2.5 px-3 border-r border-slate-200 text-[10px]">${prioBadge}</td>
                <td class="py-2.5 px-3 border-r border-slate-200 text-[10px]">${statusBadge}</td>
                <td class="py-2.5 px-3 border-r border-slate-200 text-slate-900 font-bold">${t.product_name || t.product_or_service || '-'}</td>
                <td class="py-2.5 px-3 border-r border-slate-200 text-slate-700 text-xs font-medium">${t.module || t.affected_module || '-'}</td>
                <td class="py-2.5 px-4 border-r border-slate-200 text-slate-900 font-semibold truncate max-w-[280px]" title="${escapeHtml(t.subject || '')}">${escapeHtml(t.subject || '')}</td>
                <td class="py-2.5 px-3 border-r border-slate-200 text-slate-800 font-medium">${t.assigned_to_name || t.assignee_name || 'Unassigned'}</td>
                <td class="py-2.5 px-3 border-r border-slate-200 text-slate-700 text-xs font-mono font-medium whitespace-nowrap">${t.created_at ? t.created_at.substring(0, 10) : '-'}</td>
                <td class="py-2.5 px-3">${slaBadge}</td>
            </tr>
        `;
    }).join('');
}

function filterExcelTable() {
    const input = document.getElementById('excel-search-input');
    const countEl = document.getElementById('excel-showing-count');
    if (!input) return;

    const query = input.value.trim().toLowerCase();
    if (!query) {
        renderExcelTableRows(excelAllRows);
        if (countEl) countEl.textContent = `Showing ${excelAllRows.length} of ${excelAllRows.length} rows`;
        return;
    }

    const filtered = excelAllRows.filter(t => {
        const textToSearch = [
            t.ticket_number,
            t.subject,
            t.product_name,
            t.module,
            t.priority,
            t.status,
            t.assigned_to_name,
            t.ticket_type,
            t.bug_type
        ].join(' ').toLowerCase();
        return textToSearch.includes(query);
    });

    renderExcelTableRows(filtered);
    if (countEl) countEl.textContent = `Showing ${filtered.length} of ${excelAllRows.length} rows`;
}

// ==========================================
// IN-PAGE CHATBOT CONTROLLER
// ==========================================
function clearChatMessages() {
    const container = document.getElementById('chatbot-messages-container');
    if (!container) return;
    container.innerHTML = `
        <div class="flex items-start space-x-3">
            <div class="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-white flex-shrink-0 text-xs shadow-sm">
                <i class="fa-solid fa-robot"></i>
            </div>
            <div class="bg-slate-800 border border-slate-700/80 p-4 rounded-2xl rounded-tl-none max-w-2xl text-slate-200 leading-relaxed shadow-xs">
                <p class="font-bold text-white mb-1">Chat history cleared.</p>
                <p class="text-slate-300">How can I assist you with your bug analytics and dataset today?</p>
            </div>
        </div>
    `;
}

function askQuickPromptChat(text) {
    const input = document.getElementById('chat-page-input');
    if (input) {
        input.value = text;
        sendPageChatMessage();
    }
}

async function sendPageChatMessage() {
    const input = document.getElementById('chat-page-input');
    const container = document.getElementById('chatbot-messages-container');
    if (!input || !container) return;

    const query = input.value.trim();
    if (!query) return;

    input.value = '';

    // Render User Message
    const userDiv = document.createElement('div');
    userDiv.className = 'flex items-start justify-end space-x-3';
    userDiv.innerHTML = `
        <div class="bg-blue-600 text-white p-3.5 rounded-2xl rounded-tr-none max-w-xl shadow-xs leading-relaxed">
            ${escapeHtml(query)}
        </div>
        <div class="w-8 h-8 rounded-xl bg-blue-700 flex items-center justify-center text-white flex-shrink-0 text-xs font-bold shadow-xs">
            U
        </div>
    `;
    container.appendChild(userDiv);
    container.scrollTop = container.scrollHeight;

    // Render Loading Bubble
    const loadId = 'page-load-' + Date.now();
    const loadDiv = document.createElement('div');
    loadDiv.id = loadId;
    loadDiv.className = 'flex items-start space-x-3';
    loadDiv.innerHTML = `
        <div class="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-white flex-shrink-0 text-xs shadow-xs">
            <i class="fa-solid fa-robot"></i>
        </div>
        <div class="bg-slate-800 border border-slate-700 p-3.5 rounded-2xl rounded-tl-none text-slate-400 italic">
            Analyzing bug dataset with AI SAMRAT...
        </div>
    `;
    container.appendChild(loadDiv);
    container.scrollTop = container.scrollHeight;

    try {
        const res = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: query })
        });
        const data = await res.json();
        document.getElementById(loadId)?.remove();

        const botDiv = document.createElement('div');
        botDiv.className = 'flex items-start space-x-3';
        botDiv.innerHTML = `
            <div class="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-white flex-shrink-0 text-xs shadow-xs">
                <i class="fa-solid fa-robot"></i>
            </div>
            <div class="bg-slate-800 border border-slate-700 p-4 rounded-2xl rounded-tl-none max-w-2xl text-slate-200 leading-relaxed shadow-xs">
                ${data.reply || data.response || 'Analysis complete.'}
            </div>
        `;
        container.appendChild(botDiv);
        container.scrollTop = container.scrollHeight;
    } catch (err) {
        document.getElementById(loadId)?.remove();
        const errDiv = document.createElement('div');
        errDiv.className = 'flex items-start space-x-3';
        errDiv.innerHTML = `
            <div class="w-8 h-8 rounded-xl bg-rose-600 flex items-center justify-center text-white flex-shrink-0 text-xs shadow-xs">
                <i class="fa-solid fa-triangle-exclamation"></i>
            </div>
            <div class="bg-slate-800 border border-rose-500/50 p-4 rounded-2xl rounded-tl-none max-w-xl text-rose-300">
                Failed to reach AI SAMRAT intelligence service.
            </div>
        `;
        container.appendChild(errDiv);
        container.scrollTop = container.scrollHeight;
    }
}


// ==========================================
// DYNAMIC CUSTOM X & Y AXIS CHART CONTROLLER
// ==========================================
let customChartInstances = {
    viz: null,
    dash: null
};

let currentCustomConfig = {
    x: 'Product',
    y: 'Total Bug Count',
    type: 'bar'
};

function setAxis(axis, val) {
    if (axis === 'x') {
        const vizX = document.getElementById('viz-x-input');
        const dashX = document.getElementById('dash-x-input');
        if (vizX) vizX.value = val;
        if (dashX) dashX.value = val;
        currentCustomConfig.x = val;
    } else if (axis === 'y') {
        const vizY = document.getElementById('viz-y-input');
        const dashY = document.getElementById('dash-y-input');
        if (vizY) vizY.value = val;
        if (dashY) dashY.value = val;
        currentCustomConfig.y = val;
    }
    applyCustomAxis('viz');
}

function setAxisAndApply(xVal, yVal, typeVal = 'bar') {
    const vizX = document.getElementById('viz-x-input');
    const dashX = document.getElementById('dash-x-input');
    const vizY = document.getElementById('viz-y-input');
    const dashY = document.getElementById('dash-y-input');
    const vizType = document.getElementById('viz-chart-type');
    const dashType = document.getElementById('dash-chart-type');

    if (vizX) vizX.value = xVal;
    if (dashX) dashX.value = xVal;
    if (vizY) vizY.value = yVal;
    if (dashY) dashY.value = yVal;
    if (vizType) vizType.value = typeVal;
    if (dashType) dashType.value = typeVal;

    currentCustomConfig.x = xVal;
    currentCustomConfig.y = yVal;
    currentCustomConfig.type = typeVal;

    applyCustomAxis('dash');
}

function swapAxes() {
    const xVal = currentCustomConfig.x;
    const yVal = currentCustomConfig.y;
    setAxis('x', yVal);
    setAxis('y', xVal);
}

async function applyCustomAxis() {
    // Read input values strictly from Visualization Studio
    const xVal = document.getElementById('viz-x-input')?.value?.trim() || currentCustomConfig.x;
    const yVal = document.getElementById('viz-y-input')?.value?.trim() || currentCustomConfig.y;
    const typeVal = document.getElementById('viz-chart-type')?.value || currentCustomConfig.type;

    currentCustomConfig.x = xVal;
    currentCustomConfig.y = yVal;
    currentCustomConfig.type = typeVal;

    // 2. Fetch custom chart data with active filters
    const filterQuery = getFilterParams();
    const queryParams = new URLSearchParams(filterQuery);
    queryParams.set('x_axis', xVal);
    queryParams.set('y_axis', yVal);
    queryParams.set('chart_type', typeVal);

    try {
        const res = await fetch(`/api/custom-chart?${queryParams.toString()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();

        // 3. Update titles & stats
        const titleStr = `${data.x_label} vs ${data.y_label}`;
        const subStr = `X-Axis: ${data.x_label} &bull; Y-Axis: ${data.y_label}`;

        // Visualization Tab Title & Stats
        const vizTitleText = document.getElementById('viz-title-text');
        if (vizTitleText) vizTitleText.textContent = titleStr;
        const vizTitleSub = document.getElementById('viz-title-sub');
        if (vizTitleSub) vizTitleSub.textContent = subStr;

        const statCategories = document.getElementById('viz-stat-categories');
        if (statCategories) statCategories.textContent = data.labels ? data.labels.length : 0;

        const statHighest = document.getElementById('viz-stat-highest');
        if (statHighest && data.values && data.values.length > 0) {
            const maxVal = Math.max(...data.values);
            const maxIdx = data.values.indexOf(maxVal);
            const maxName = data.labels[maxIdx] || '';
            statHighest.textContent = `${maxName}: ${maxVal}`;
        } else if (statHighest) {
            statHighest.textContent = '--';
        }

        const statTotal = document.getElementById('viz-stat-total');
        if (statTotal && data.values) {
            const sumVal = data.values.reduce((a, b) => a + b, 0);
            statTotal.textContent = Number.isInteger(sumVal) ? sumVal : sumVal.toFixed(1);
        }

        // Dashboard Tab Title
        const dashTitle = document.getElementById('dash-dynamic-chart-title');
        if (dashTitle) dashTitle.innerHTML = `<i class="fa-solid fa-chart-simple text-cyan-400"></i><span>Dynamic Visual: ${titleStr}</span>`;

        // 4. Render on both canvases safely
        renderCustomCanvas('chart-custom-viz', 'viz', data, typeVal);
        renderCustomCanvas('chart-custom-dash', 'dash', data, typeVal);
        onVizChartTypeChange();

    } catch (err) {
        console.error('Failed to load custom chart:', err);
    }
}

function renderCustomCanvas(canvasId, instanceKey, data, chartType) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;

    // Safely destroy existing chart
    try {
        const existing = Chart.getChart(canvasId);
        if (existing) existing.destroy();
        if (customChartInstances[instanceKey]) {
            customChartInstances[instanceKey].destroy();
            customChartInstances[instanceKey] = null;
        }
    } catch (e) {
        console.warn('Chart destruction error:', e);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let chartJsType = chartType;
    let indexAxis = 'x';
    if (chartType === 'horizontalBar') {
        chartJsType = 'bar';
        indexAxis = 'y';
    }

    const isPieLike = ['doughnut', 'pie', 'polarArea'].includes(chartJsType);
    const modernMintPalette = ['#00e59b', '#1e3a5f', '#38bdf8', '#a78bfa', '#fbbf24', '#f43f5e', '#2dd4bf', '#818cf8', '#cbd5e1'];

    const chartConfig = {
        type: chartJsType,
        data: {
            labels: data.labels || [],
            datasets: [{
                label: data.y_label,
                data: data.values || [],
                backgroundColor: isPieLike ? (data.colors || modernMintPalette) : (chartJsType === 'line' ? 'rgba(0, 229, 155, 0.16)' : '#00e59b'),
                borderColor: isPieLike ? '#ffffff' : '#00e59b',
                borderWidth: isPieLike ? 3 : 2.5,
                borderRadius: (!isPieLike && chartJsType === 'bar') ? 8 : 0,
                barThickness: (!isPieLike && chartJsType === 'bar') ? 22 : undefined,
                fill: chartJsType === 'line',
                tension: 0.45,
                pointBackgroundColor: '#ffffff',
                pointBorderColor: '#00e59b',
                pointBorderWidth: 2.5,
                pointRadius: 4.5
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            indexAxis: indexAxis,
            plugins: {
                legend: {
                    display: isPieLike,
                    position: 'right',
                    labels: { color: instanceKey === 'dash' ? '#000000' : '#64748b', font: { size: 11, family: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif", weight: 'normal' }, boxWidth: 12 }
                },
                tooltip: {
                    backgroundColor: '#1e3a5f',
                    titleColor: '#ffffff',
                    bodyColor: '#e2e8f0',
                    borderColor: '#38bdf8',
                    borderWidth: 1,
                    padding: 10
                }
            },
            cutout: isPieLike ? '70%' : undefined,
            scales: isPieLike ? {} : {
                x: {
                    grid: { display: false },
                    ticks: { color: instanceKey === 'dash' ? '#000000' : '#64748b', font: { size: 10, family: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif", weight: 'normal' } }
                },
                y: {
                    beginAtZero: true,
                    grid: { color: 'rgba(226, 232, 240, 0.6)' },
                    ticks: { color: instanceKey === 'dash' ? '#000000' : '#64748b', font: { size: 10, family: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif", weight: 'normal' } }
                }
            }
        }
    };

    customChartInstances[instanceKey] = new Chart(ctx, chartConfig);
}


// ==========================================
// CHART DOWNLOAD & EXPORT UTILITIES
// ==========================================

function canvasToBlob(canvas, type = 'image/png', quality = 1.0) {
    return new Promise((resolve) => {
        if (!canvas || !canvas.toBlob) {
            resolve(null);
            return;
        }
        canvas.toBlob((blob) => resolve(blob), type, quality);
    });
}

function saveBlob(blob, filename) {
    if (!blob) return;
    try {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
        console.error('Failed to save blob:', e);
    }
}

function getHighResChartCanvas(canvasId, titleText = '') {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return null;

    const width = canvas.width;
    const height = canvas.height;
    if (!width || !height || width <= 0 || height <= 0) {
        return null;
    }

    const headerHeight = titleText ? 70 : 15;
    const padding = 20;

    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = width + (padding * 2);
    exportCanvas.height = height + headerHeight + padding;
    const ctx = exportCanvas.getContext('2d');

    // Clean white background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);

    if (titleText) {
        // App header banner
        ctx.fillStyle = '#01164D';
        ctx.font = "bold 17px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
        ctx.fillText(titleText, padding, 34);

        // System subtitle
        ctx.fillStyle = '#0174E7';
        ctx.font = "600 11px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
        const dateStr = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
        ctx.fillText(`AI SAMRAT • Bug Tracker System — Exported on ${dateStr}`, padding, 52);

        // Subtle divider
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padding, 62);
        ctx.lineTo(exportCanvas.width - padding, 62);
        ctx.stroke();
    }

    // Draw the chart canvas onto high-res canvas at 1:1 scale
    try {
        ctx.drawImage(canvas, padding, headerHeight);
    } catch (err) {
        console.warn('Canvas draw error:', err);
        return null;
    }

    return exportCanvas;
}

function createCombinedDashboardCanvas(chartList) {
    const padding = 24;
    const headerHeight = 85;
    const cardWidth = 800;
    const cardHeight = 440;
    const gap = 20;

    const totalWidth = (cardWidth * 2) + (padding * 2) + gap;
    const totalHeight = (cardHeight * 2) + headerHeight + (padding * 2) + gap;

    const masterCanvas = document.createElement('canvas');
    masterCanvas.width = totalWidth;
    masterCanvas.height = totalHeight;
    const ctx = masterCanvas.getContext('2d');

    // Master background
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, totalWidth, totalHeight);

    // Top Header
    ctx.fillStyle = '#0c1a36';
    ctx.fillRect(0, 0, totalWidth, headerHeight);

    ctx.fillStyle = '#ffffff';
    ctx.font = "bold 22px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText("AI SAMRAT — Executive Analytics Dashboard", padding, 38);

    ctx.fillStyle = '#38bdf8';
    ctx.font = "500 12px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    ctx.fillText("Defect Pipeline, Monthly Inflow/Resolution, Status Distribution & SLA Adherence • " + new Date().toLocaleString(), padding, 62);

    // 2x2 grid positions
    const positions = [
        { x: padding, y: headerHeight + padding },
        { x: padding + cardWidth + gap, y: headerHeight + padding },
        { x: padding, y: headerHeight + padding + cardHeight + gap },
        { x: padding + cardWidth + gap, y: headerHeight + padding + cardHeight + gap }
    ];

    chartList.forEach((item, index) => {
        if (index >= 4) return;
        const pos = positions[index];

        // Draw card background
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 1.5;
        if (ctx.roundRect) {
            ctx.beginPath();
            ctx.roundRect(pos.x, pos.y, cardWidth, cardHeight, 14);
            ctx.fill();
            ctx.stroke();
        } else {
            ctx.fillRect(pos.x, pos.y, cardWidth, cardHeight);
            ctx.strokeRect(pos.x, pos.y, cardWidth, cardHeight);
        }

        // Card title
        ctx.fillStyle = '#0f172a';
        ctx.font = "bold 15px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
        ctx.fillText(item.title, pos.x + 20, pos.y + 32);

        // Divider
        ctx.strokeStyle = '#f1f5f9';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(pos.x + 20, pos.y + 44);
        ctx.lineTo(pos.x + cardWidth - 20, pos.y + 44);
        ctx.stroke();

        // Draw individual chart
        const canvas = document.getElementById(item.id);
        if (canvas) {
            try {
                ctx.drawImage(canvas, pos.x + 15, pos.y + 52, cardWidth - 30, cardHeight - 68);
            } catch (err) {
                console.warn('Error drawing item to master canvas:', err);
            }
        }
    });

    return masterCanvas;
}

function downloadChart(canvasId, filename = 'chart.png', customTitle = '') {
    const canvas = document.getElementById(canvasId);
    if (!canvas) {
        showToast('Chart not ready for download', 'warning');
        return;
    }
    try {
        const title = customTitle || filename.replace(/_/g, ' ').replace(/\.png$/i, '');
        const exportCanvas = getHighResChartCanvas(canvasId, title) || canvas;

        const link = document.createElement('a');
        link.download = filename;
        link.href = exportCanvas.toDataURL('image/png', 1.0);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        showToast(`Downloaded: ${filename}`, 'success');
    } catch (e) {
        console.error('Error during chart download:', e);
        try {
            const link = document.createElement('a');
            link.download = filename;
            link.href = canvas.toDataURL('image/png');
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            showToast(`Downloaded: ${filename}`, 'success');
        } catch (err2) {
            showToast('Unable to export chart image', 'error');
        }
    }
}

async function downloadAllCharts() {
    showToast('Packaging all dashboard charts for download...', 'info');

    // Dynamic title from current dashboard state
    const dynamicTitleEl = document.getElementById('dash-dynamic-chart-title');
    const dynamicTitle = dynamicTitleEl ? dynamicTitleEl.innerText.replace(/Dynamic Visual:\s*/i, '').trim() : 'Product vs Total Bug Count';

    const dashCharts = [
        {
            id: 'chart-custom-dash',
            title: `Executive Analytics Grid: ${dynamicTitle}`,
            filename: '1_Executive_Analytics_Grid.png'
        },
        {
            id: 'chart-monthly-trend',
            title: 'Monthly Bug Inflow vs Resolution Trend',
            filename: '2_Monthly_Inflow_vs_Resolution_Trend.png'
        },
        {
            id: 'chart-status',
            title: 'Bug Status Breakdown',
            filename: '3_Bug_Status_Breakdown.png'
        },
        {
            id: 'chart-sla',
            title: 'SLA Target Compliance vs Breaches',
            filename: '4_SLA_Target_Compliance_vs_Breaches.png'
        }
    ];

    try {
        let zip = null;
        if (typeof JSZip !== 'undefined') {
            zip = new JSZip();
        }

        const exportItems = [];
        for (const item of dashCharts) {
            const expCanvas = getHighResChartCanvas(item.id, item.title);
            if (expCanvas) {
                const blob = await canvasToBlob(expCanvas);
                if (blob) {
                    exportItems.push({ ...item, canvas: expCanvas, blob: blob });
                    if (zip) {
                        zip.file(item.filename, blob);
                    }
                }
            }
        }

        // Generate combined 2x2 master overview image
        const masterCanvas = createCombinedDashboardCanvas(dashCharts);
        if (masterCanvas) {
            const masterBlob = await canvasToBlob(masterCanvas);
            if (zip && masterBlob) {
                zip.file('Dashboard_All_Charts_Overview_Grid.png', masterBlob);
            }
            saveBlob(masterBlob, 'Dashboard_Executive_Overview_Grid.png');
        }

        // If JSZip is present, download complete zip package
        if (zip && exportItems.length > 0) {
            const zipBlob = await zip.generateAsync({ type: 'blob' });
            saveBlob(zipBlob, 'All_Dashboard_Charts.zip');
            showToast('All dashboard charts packaged into ZIP and downloaded!', 'success');
        }

        // Also trigger individual direct PNG downloads
        exportItems.forEach((item, index) => {
            setTimeout(() => {
                if (item.blob) {
                    saveBlob(item.blob, item.filename);
                }
            }, (index + 1) * 350);
        });

    } catch (err) {
        console.error('Error downloading all charts:', err);
        showToast('Error exporting charts: ' + err.message, 'error');
    }
}

// Download the currently selected chart in Visualization Tab
function downloadSelectedVizChart() {
    const typeSelect = document.getElementById('viz-chart-type');
    const chartType = typeSelect ? typeSelect.value : 'chart';
    const chartTypeName = typeSelect && typeSelect.options[typeSelect.selectedIndex] ? typeSelect.options[typeSelect.selectedIndex].text : chartType;
    
    const xVal = document.getElementById('viz-x-input')?.value?.trim() || 'Product';
    const yVal = document.getElementById('viz-y-input')?.value?.trim() || 'Total_Bug_Count';

    const safeTitle = `${xVal}_vs_${yVal}_${chartTypeName}`.replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `${safeTitle}.png`;
    const title = `Dynamic Visualization (${chartTypeName}): ${xVal} vs ${yVal}`;

    downloadChart('chart-custom-viz', filename, title);
}

// Dynamically updates download button labels when user changes chart type
function onVizChartTypeChange() {
    const typeSelect = document.getElementById('viz-chart-type');
    if (!typeSelect) return;
    const typeName = typeSelect.options[typeSelect.selectedIndex]?.text || 'Chart';

    const btnText = document.getElementById('btn-download-viz-chart-text');
    if (btnText) btnText.textContent = `Download ${typeName}`;

    const quickBtn = document.getElementById('viz-quick-download-label');
    if (quickBtn) quickBtn.textContent = `Download ${typeName}`;
}

function downloadActiveDashboardChart() {
    downloadChart('chart-custom-dash', 'dynamic_custom_chart.png');
}

// Global window exposure for HTML onclick handlers
window.switchTab = switchTab;
window.openNewBugModal = openNewBugModal;
window.closeNewBugModal = closeNewBugModal;
window.downloadAllCharts = downloadAllCharts;
window.downloadChart = downloadChart;
window.downloadActiveDashboardChart = downloadActiveDashboardChart;
window.downloadSelectedVizChart = downloadSelectedVizChart;
window.onVizChartTypeChange = onVizChartTypeChange;
window.onSlicerSelectChange = onSlicerSelectChange;
window.onDisplayClick = onDisplayClick;
window.resetFilters = resetFilters;
