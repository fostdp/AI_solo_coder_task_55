document.addEventListener('DOMContentLoaded', function() {
    initApp();
});

let currentUser = null;
let inspectionPoints = [];
let currentTaskId = null;
let usersList = [];

async function initApp() {
    await loadUserInfo();
    await loadUsers();
    await loadInspectionPoints();
    initTabNavigation();
    initModal();
    initTaskModal();
    initLogout();
    initHistoryDate();
    initImagePreview();
    initTaskFilters();
}

async function loadUsers() {
    try {
        const response = await fetch('/api/users', {
            cache: 'no-store',
            headers: {
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                'Pragma': 'no-cache',
                'Expires': '0'
            }
        });
        usersList = await response.json();
    } catch (error) {
        console.error('加载用户列表失败:', error);
    }
}

async function compressImage(file, maxWidth = 1200, quality = 0.8) {
    return new Promise((resolve, reject) => {
        if (!file.type.startsWith('image/')) {
            resolve(file);
            return;
        }
        
        const maxSize = 1024 * 1024;
        if (file.size <= maxSize) {
            resolve(file);
            return;
        }
        
        const reader = new FileReader();
        reader.onload = function(e) {
            const img = new Image();
            img.onload = function() {
                let width = img.width;
                let height = img.height;
                
                if (width > maxWidth) {
                    height = (height * maxWidth) / width;
                    width = maxWidth;
                }
                
                const canvas = document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, width, height);
                
                canvas.toBlob(function(blob) {
                    if (blob) {
                        const compressedFile = new File([blob], file.name, {
                            type: 'image/jpeg',
                            lastModified: Date.now()
                        });
                        resolve(compressedFile);
                    } else {
                        resolve(file);
                    }
                }, 'image/jpeg', quality);
            };
            img.onerror = function() {
                reject(new Error('图片加载失败'));
            };
            img.src = e.target.result;
        };
        reader.onerror = function() {
            reject(new Error('文件读取失败'));
        };
        reader.readAsDataURL(file);
    });
}

async function loadUserInfo() {
    try {
        const response = await fetch('/api/user-info', {
            cache: 'no-store',
            headers: {
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                'Pragma': 'no-cache',
                'Expires': '0'
            }
        });
        const data = await response.json();
        currentUser = data;
        
        document.getElementById('user-name').textContent = data.real_name;
        document.getElementById('user-role').textContent = data.role === 'supervisor' ? '主管' : '巡检员';
        
        if (data.role === 'supervisor') {
            document.getElementById('supervisor-tab').style.display = 'block';
            document.getElementById('export-tasks').style.display = 'inline-block';
        }
    } catch (error) {
        console.error('加载用户信息失败:', error);
    }
}

async function loadInspectionPoints() {
    try {
        const response = await fetch('/api/points', {
            cache: 'no-store',
            headers: {
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                'Pragma': 'no-cache',
                'Expires': '0'
            }
        });
        inspectionPoints = await response.json();
        
        updateMapStatuses();
        renderPointsList();
    } catch (error) {
        console.error('加载巡检点失败:', error);
        showToast('加载巡检点失败', 'error');
    }
}

function updateMapStatuses() {
    inspectionPoints.forEach(point => {
        const svgElement = document.getElementById(point.svg_id);
        if (svgElement) {
            const statusMarker = svgElement.querySelector('.status-marker');
            if (statusMarker) {
                statusMarker.setAttribute('fill', getStatusColor(point.status));
            }
        }
    });
}

function getStatusColor(status) {
    switch (status) {
        case 'normal':
            return '#4caf50';
        case 'hazard':
            return '#f44336';
        default:
            return '#9e9e9e';
    }
}

function getStatusText(status) {
    switch (status) {
        case 'normal':
            return '正常';
        case 'hazard':
            return '有隐患';
        default:
            return '未巡检';
    }
}

function getStatusEmoji(status) {
    switch (status) {
        case 'normal':
            return '✅';
        case 'hazard':
            return '⚠️';
        default:
            return '⏳';
    }
}

function getTaskStatusText(status) {
    switch (status) {
        case 'pending':
            return '待分配';
        case 'in_progress':
            return '处理中';
        case 'resolved':
            return '已完成';
        default:
            return status;
    }
}

function renderPointsList() {
    const container = document.getElementById('points-list');
    container.innerHTML = '';
    
    inspectionPoints.forEach(point => {
        const card = document.createElement('div');
        card.className = 'point-card';
        card.dataset.pointId = point.id;
        card.onclick = () => openRecordModal(point.id);
        
        let statusDisplay = getStatusText(point.status);
        if (point.has_pending_task) {
            statusDisplay += ' (有未处理整改任务)';
        }
        
        card.innerHTML = `
            <div class="point-status ${point.status}">
                ${getStatusEmoji(point.status)}
            </div>
            <div class="point-info">
                <h3>${point.name}</h3>
                <p>${point.description || '巡检点'}</p>
                <p class="status-text ${point.status}">
                    ${statusDisplay}
                    ${point.latest_record ? ` - ${point.latest_record.inspector} ${point.latest_record.time}` : ''}
                </p>
            </div>
        `;
        
        container.appendChild(card);
    });
}

function initTabNavigation() {
    const tabBtns = document.querySelectorAll('.tab-btn');
    
    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const tabId = btn.dataset.tab;
            
            tabBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            
            document.querySelectorAll('.tab-content').forEach(content => {
                content.classList.remove('active');
            });
            document.getElementById(`${tabId}-tab`).classList.add('active');
            
            if (tabId === 'map') {
                loadInspectionPoints();
            } else if (tabId === 'history') {
                loadHistoryRecords();
            } else if (tabId === 'supervisor' && currentUser.role === 'supervisor') {
                loadSupervisorView();
            } else if (tabId === 'tasks') {
                loadTasks();
            }
        });
    });
}

function initTaskFilters() {
    document.getElementById('task-status-filter').addEventListener('change', loadTasks);
    document.getElementById('refresh-tasks').addEventListener('click', loadTasks);
    document.getElementById('export-tasks').addEventListener('click', exportWeeklyTasks);
}

async function loadTasks() {
    const statusFilter = document.getElementById('task-status-filter').value;
    const container = document.getElementById('tasks-list');
    
    container.innerHTML = `
        <div class="empty-state">
            <div class="empty-icon">⏳</div>
            <div class="empty-text">正在加载任务列表...</div>
        </div>
    `;
    
    try {
        const response = await fetch(`/api/tasks?status=${statusFilter}`, {
            cache: 'no-store',
            headers: {
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                'Pragma': 'no-cache',
                'Expires': '0'
            }
        });
        const tasks = await response.json();
        
        renderTasksList(tasks);
    } catch (error) {
        console.error('加载任务列表失败:', error);
        showToast('加载任务列表失败', 'error');
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">❌</div>
                <div class="empty-text">加载失败，请重试</div>
            </div>
        `;
    }
}

function renderTasksList(tasks) {
    const container = document.getElementById('tasks-list');
    
    if (!tasks || tasks.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">📭</div>
                <div class="empty-text">暂无整改任务</div>
            </div>
        `;
        return;
    }
    
    container.innerHTML = tasks.map(task => {
        let statusClass = task.status;
        if (task.is_overdue) {
            statusClass = 'overdue';
        }
        
        let cardClass = `task-card status-${task.status}`;
        if (task.is_overdue) {
            cardClass += ' status-overdue';
        }
        
        return `
            <div class="${cardClass}" onclick="openTaskDetailModal(${task.id})">
                <div class="task-card-header">
                    <h4>${task.point_name}</h4>
                    <span class="task-status-badge ${statusClass}">
                        ${task.is_overdue ? '⚠️ 已逾期' : getTaskStatusText(task.status)}
                    </span>
                </div>
                <div class="task-card-body">
                    <div class="task-card-meta">
                        <span>📍 发现人: ${task.reporter_name}</span>
                        <span>👤 处理人: ${task.handler_name || '未分配'}</span>
                        <span>⏰ 创建时间: ${task.created_at}</span>
                        <span>📅 整改期限: ${task.deadline || '未设置'}</span>
                    </div>
                </div>
                ${task.hazard_description ? `<p class="record-description">${task.hazard_description}</p>` : ''}
            </div>
        `;
    }).join('');
}

async function openTaskDetailModal(taskId) {
    currentTaskId = taskId;
    const modal = document.getElementById('task-detail-modal');
    
    modal.classList.add('active');
    
    try {
        const response = await fetch(`/api/task/${taskId}`, {
            cache: 'no-store',
            headers: {
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                'Pragma': 'no-cache',
                'Expires': '0'
            }
        });
        const task = await response.json();
        
        renderTaskDetail(task);
    } catch (error) {
        console.error('加载任务详情失败:', error);
        showToast('加载任务详情失败', 'error');
    }
}

function renderTaskDetail(task) {
    document.getElementById('task-detail-point-name').textContent = task.point_name;
    document.getElementById('task-detail-reporter').textContent = task.reporter_name;
    document.getElementById('task-detail-handler').textContent = task.handler_name || '未分配';
    document.getElementById('task-detail-created').textContent = task.created_at;
    document.getElementById('task-detail-deadline').textContent = task.deadline || '未设置';
    
    let statusClass = task.status;
    if (task.is_overdue) {
        statusClass = 'overdue';
    }
    const statusBadge = document.getElementById('task-detail-status');
    statusBadge.className = `task-status-badge ${statusClass}`;
    statusBadge.textContent = task.is_overdue ? '⚠️ 已逾期' : getTaskStatusText(task.status);
    
    document.getElementById('task-detail-hazard-desc').innerHTML = 
        task.hazard_description ? `<p>${task.hazard_description}</p>` : '<p>暂无描述</p>';
    
    const hazardImageDiv = document.getElementById('task-detail-hazard-image');
    const hazardImg = document.getElementById('task-hazard-img');
    if (task.hazard_image_url) {
        hazardImg.src = task.hazard_image_url;
        hazardImageDiv.style.display = 'block';
    } else {
        hazardImageDiv.style.display = 'none';
    }
    
    const rectSection = document.getElementById('task-rect-section');
    if (task.rectification_measure) {
        rectSection.style.display = 'block';
        document.getElementById('task-detail-rect-measure').innerHTML = `<p>${task.rectification_measure}</p>`;
    } else {
        rectSection.style.display = 'none';
    }
    
    const resultSection = document.getElementById('task-result-section');
    if (task.status === 'resolved') {
        resultSection.style.display = 'block';
        document.getElementById('task-detail-rect-result').innerHTML = 
            task.rectification_result ? `<p>${task.rectification_result}</p>` : '<p>暂无处理结果</p>';
        
        const rectImageDiv = document.getElementById('task-detail-rect-image');
        const rectImg = document.getElementById('task-rect-img');
        if (task.rectification_image_url) {
            rectImg.src = task.rectification_image_url;
            rectImageDiv.style.display = 'block';
        } else {
            rectImageDiv.style.display = 'none';
        }
    } else {
        resultSection.style.display = 'none';
    }
    
    renderTimeline(task.timelines);
    renderTaskActions(task);
    populateHandlerSelect();
    initTaskImagePreview();
}

function renderTimeline(timelines) {
    const container = document.getElementById('task-timeline');
    
    if (!timelines || timelines.length === 0) {
        container.innerHTML = '<p class="empty-text">暂无操作记录</p>';
        return;
    }
    
    container.innerHTML = timelines.map(tl => `
        <div class="timeline-item">
            <div class="timeline-dot ${tl.action}"></div>
            <div class="timeline-content">
                <div class="timeline-user">${tl.user_name}</div>
                <div class="timeline-time">${tl.created_at}</div>
                <div class="timeline-desc">${tl.description}</div>
            </div>
        </div>
    `).join('');
}

function renderTaskActions(task) {
    const actionAssign = document.getElementById('action-assign');
    const actionDeadline = document.getElementById('action-deadline');
    const actionMeasure = document.getElementById('action-measure');
    const actionResolve = document.getElementById('action-resolve');
    const actionReopen = document.getElementById('action-reopen');
    
    actionAssign.style.display = 'none';
    actionDeadline.style.display = 'none';
    actionMeasure.style.display = 'none';
    actionResolve.style.display = 'none';
    actionReopen.style.display = 'none';
    
    if (task.status === 'resolved') {
        actionReopen.style.display = 'block';
        return;
    }
    
    if (task.status === 'pending') {
        actionAssign.style.display = 'block';
        actionDeadline.style.display = 'block';
    } else if (task.status === 'in_progress') {
        actionDeadline.style.display = 'block';
        actionMeasure.style.display = 'block';
        actionResolve.style.display = 'block';
    }
}

function populateHandlerSelect() {
    const select = document.getElementById('assign-handler');
    select.innerHTML = '<option value="">选择处理人</option>';
    
    usersList.forEach(user => {
        select.innerHTML += `<option value="${user.id}">${user.real_name}</option>`;
    });
}

function initTaskImagePreview() {
    const imageInput = document.getElementById('rect-image');
    const imagePreview = document.getElementById('rect-image-preview');
    const placeholder = imageInput.parentElement.querySelector('.upload-placeholder');
    
    imageInput.onchange = function() {
        const file = this.files[0];
        if (file) {
            const reader = new FileReader();
            reader.onload = function(e) {
                imagePreview.src = e.target.result;
                imagePreview.style.display = 'block';
                placeholder.style.display = 'none';
            };
            reader.readAsDataURL(file);
        } else {
            imagePreview.style.display = 'none';
            placeholder.style.display = 'block';
        }
    };
}

async function handleTaskAction(action) {
    if (!currentTaskId) {
        showToast('无效的任务', 'error');
        return;
    }
    
    const formData = new FormData();
    formData.append('action', action);
    
    switch (action) {
        case 'assign':
            const handlerId = document.getElementById('assign-handler').value;
            if (!handlerId) {
                showToast('请选择处理人', 'error');
                return;
            }
            formData.append('handler_id', handlerId);
            break;
            
        case 'update_deadline':
            const deadline = document.getElementById('update-deadline').value;
            if (!deadline) {
                showToast('请选择截止日期', 'error');
                return;
            }
            formData.append('deadline', deadline);
            break;
            
        case 'update_measure':
            const measure = document.getElementById('rect-measure').value;
            if (!measure.trim()) {
                showToast('请填写整改措施', 'error');
                return;
            }
            formData.append('rectification_measure', measure);
            break;
            
        case 'resolve':
            const result = document.getElementById('rect-result').value;
            if (!result.trim()) {
                showToast('请填写处理结果', 'error');
                return;
            }
            formData.append('rectification_result', result);
            
            const rectImage = document.getElementById('rect-image').files[0];
            if (rectImage) {
                const compressedImage = await compressImage(rectImage);
                formData.append('image', compressedImage);
            }
            break;
    }
    
    try {
        showToast('正在处理...', 'success');
        
        const response = await fetch(`/api/task/${currentTaskId}/handle`, {
            method: 'POST',
            body: formData
        });
        
        const result = await response.json();
        
        if (result.success) {
            showToast('操作成功', 'success');
            await openTaskDetailModal(currentTaskId);
            loadTasks();
            loadInspectionPoints();
        } else {
            showToast(result.message || '操作失败', 'error');
        }
    } catch (error) {
        console.error('操作失败:', error);
        showToast('操作失败，请重试', 'error');
    }
}

function exportWeeklyTasks() {
    window.location.href = '/api/export/weekly';
}

function initModal() {
    const modal = document.getElementById('record-modal');
    const closeBtns = document.querySelectorAll('.modal-close, .modal-close-btn');
    
    closeBtns.forEach(btn => {
        btn.addEventListener('click', function() {
            const targetModal = this.dataset.modal || 'record-modal';
            closeModal(targetModal);
        });
    });
    
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeModal('record-modal');
        }
    });
    
    const form = document.getElementById('record-form');
    form.addEventListener('submit', handleFormSubmit);
}

function initTaskModal() {
    const taskModal = document.getElementById('task-detail-modal');
    
    taskModal.addEventListener('click', (e) => {
        if (e.target === taskModal) {
            closeModal('task-detail-modal');
        }
    });
}

function closeModal(modalId = 'record-modal') {
    const modal = document.getElementById(modalId);
    if (modal) {
        modal.classList.remove('active');
    }
    if (modalId === 'task-detail-modal') {
        currentTaskId = null;
    }
}

async function openRecordModal(pointId) {
    const modal = document.getElementById('record-modal');
    const point = inspectionPoints.find(p => p.id === pointId);
    
    if (!point) return;
    
    document.getElementById('modal-point-name').textContent = point.name;
    document.getElementById('record-point-id').value = pointId;
    
    const currentStatusDiv = document.getElementById('modal-current-status');
    if (point.latest_record || point.has_pending_task) {
        currentStatusDiv.style.display = 'block';
        
        let statusHtml = '<h4>当前状态：</h4><div class="current-status-info">';
        
        if (point.has_pending_task) {
            statusHtml += `<span class="status-badge hazard">⚠️ 有未处理整改任务</span><br>`;
        }
        
        if (point.latest_record) {
            statusHtml += `
                <span class="status-badge ${point.status}">${getStatusText(point.status)}</span>
                ${point.latest_record.inspector} - ${point.latest_record.time}
                ${point.latest_record.description ? `<br><small>描述: ${point.latest_record.description}</small>` : ''}
            `;
        }
        
        statusHtml += '</div>';
        currentStatusDiv.innerHTML = statusHtml;
    } else {
        currentStatusDiv.style.display = 'none';
    }
    
    document.getElementById('record-form').reset();
    document.getElementById('image-preview').style.display = 'none';
    document.querySelector('.upload-placeholder').style.display = 'block';
    
    modal.classList.add('active');
}

async function handleFormSubmit(e) {
    e.preventDefault();
    
    const pointId = document.getElementById('record-point-id').value;
    const status = document.querySelector('input[name="status"]:checked')?.value;
    const description = document.getElementById('record-description').value;
    const imageFile = document.getElementById('record-image').files[0];
    
    if (!status) {
        showToast('请选择巡检状态', 'error');
        return;
    }
    
    showToast('正在保存...', 'success');
    
    try {
        const formData = new FormData();
        formData.append('status', status);
        formData.append('description', description);
        
        if (imageFile) {
            showToast('正在压缩图片...', 'success');
            const compressedFile = await compressImage(imageFile);
            formData.append('image', compressedFile);
        }
        
        const response = await fetch(`/api/record/${pointId}`, {
            method: 'POST',
            body: formData
        });
        
        const result = await response.json();
        
        if (result.success) {
            if (status === 'hazard') {
                showToast('记录已保存，已自动生成整改任务', 'success');
            } else {
                showToast('记录保存成功', 'success');
            }
            closeModal('record-modal');
            await loadInspectionPoints();
        } else {
            showToast(result.message || '保存失败', 'error');
        }
    } catch (error) {
        console.error('提交记录失败:', error);
        showToast('提交失败，请重试', 'error');
    }
}

function initHistoryDate() {
    const today = new Date().toISOString().split('T')[0];
    const dateInput = document.getElementById('history-date');
    dateInput.value = today;
    dateInput.max = today;
    
    document.getElementById('load-history').addEventListener('click', loadHistoryRecords);
}

async function loadHistoryRecords() {
    const dateStr = document.getElementById('history-date').value;
    const container = document.getElementById('history-list');
    
    container.innerHTML = `
        <div class="empty-state">
            <div class="empty-icon">⏳</div>
            <div class="empty-text">正在加载...</div>
        </div>
    `;
    
    try {
        const response = await fetch(`/api/history?date=${dateStr}`, {
            cache: 'no-store',
            headers: {
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                'Pragma': 'no-cache',
                'Expires': '0'
            }
        });
        const records = await response.json();
        
        renderHistoryRecords(records, dateStr);
    } catch (error) {
        console.error('加载历史记录失败:', error);
        showToast('加载历史记录失败', 'error');
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">❌</div>
                <div class="empty-text">加载失败，请重试</div>
            </div>
        `;
    }
}

function renderHistoryRecords(records, dateStr) {
    const container = document.getElementById('history-list');
    
    if (!records || records.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">📭</div>
                <div class="empty-text">${dateStr} 暂无巡检记录</div>
            </div>
        `;
        return;
    }
    
    container.innerHTML = records.map(record => `
        <div class="record-card">
            <div class="record-header">
                <h4>${record.point_name}</h4>
                <div class="record-meta">
                    <span>巡检人: ${record.inspector_name}</span>
                    <span>时间: ${record.inspection_time}</span>
                </div>
            </div>
            <span class="record-status-badge ${record.status}">${getStatusText(record.status)}</span>
            ${record.description ? `<p class="record-description">${record.description}</p>` : ''}
            ${record.image_url ? `<img src="${record.image_url}" class="record-image" alt="巡检图片">` : ''}
        </div>
    `).join('');
}

async function loadSupervisorView() {
    const recordsContainer = document.getElementById('supervisor-records');
    const statsContainer = document.getElementById('stats-cards');
    
    statsContainer.innerHTML = `
        <div class="stat-card total">
            <div class="stat-value">...</div>
            <div class="stat-label">加载中</div>
        </div>
    `;
    recordsContainer.innerHTML = `
        <div class="empty-state">
            <div class="empty-icon">⏳</div>
            <div class="empty-text">正在加载...</div>
        </div>
    `;
    
    try {
        const response = await fetch('/api/today-summary', {
            cache: 'no-store',
            headers: {
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                'Pragma': 'no-cache',
                'Expires': '0'
            }
        });
        const summary = await response.json();
        
        renderSupervisorStats(summary);
        renderSupervisorRecords(summary.records);
    } catch (error) {
        console.error('加载主管视图失败:', error);
        showToast('加载数据失败', 'error');
        recordsContainer.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">❌</div>
                <div class="empty-text">加载失败，请重试</div>
            </div>
        `;
    }
}

function renderSupervisorStats(summary) {
    const container = document.getElementById('stats-cards');
    container.innerHTML = `
        <div class="stat-card total">
            <div class="stat-value">${summary.total_points || 0}</div>
            <div class="stat-label">巡检点总数</div>
        </div>
        <div class="stat-card inspected">
            <div class="stat-value">${summary.inspected_count || 0}</div>
            <div class="stat-label">已巡检</div>
        </div>
        <div class="stat-card normal">
            <div class="stat-value">${summary.normal_count || 0}</div>
            <div class="stat-label">正常</div>
        </div>
        <div class="stat-card hazard">
            <div class="stat-value">${summary.hazard_count || 0}</div>
            <div class="stat-label">有隐患</div>
        </div>
        <div class="stat-card pending">
            <div class="stat-value">${summary.pending_count || 0}</div>
            <div class="stat-label">未巡检</div>
        </div>
        <div class="stat-card pending">
            <div class="stat-value">${summary.pending_tasks_count || 0}</div>
            <div class="stat-label">待处理任务</div>
        </div>
    `;
}

function renderSupervisorRecords(records) {
    const container = document.getElementById('supervisor-records');
    
    if (!records || records.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <div class="empty-icon">📭</div>
                <div class="empty-text">今日暂无巡检记录</div>
            </div>
        `;
        return;
    }
    
    container.innerHTML = records.map(record => `
        <div class="record-card">
            <div class="record-header">
                <h4>${record.point_name}</h4>
                <div class="record-meta">
                    <span>巡检人: ${record.inspector_name}</span>
                    <span>时间: ${record.inspection_time}</span>
                </div>
            </div>
            <span class="record-status-badge ${record.status}">${getStatusText(record.status)}</span>
            ${record.description ? `<p class="record-description">${record.description}</p>` : ''}
        </div>
    `).join('');
}

function initLogout() {
    document.getElementById('logout-btn').addEventListener('click', () => {
        window.location.href = '/logout';
    });
}

function initImagePreview() {
    const imageInput = document.getElementById('record-image');
    const imagePreview = document.getElementById('image-preview');
    const placeholder = document.querySelector('.upload-placeholder');
    
    imageInput.addEventListener('change', function() {
        const file = this.files[0];
        if (file) {
            const reader = new FileReader();
            reader.onload = function(e) {
                imagePreview.src = e.target.result;
                imagePreview.style.display = 'block';
                placeholder.style.display = 'none';
            };
            reader.readAsDataURL(file);
        } else {
            imagePreview.style.display = 'none';
            placeholder.style.display = 'block';
        }
    });
}

function showToast(message, type = 'success') {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = `toast ${type} show`;
    
    setTimeout(() => {
        toast.classList.remove('show');
    }, 3000);
}

document.querySelectorAll('.inspection-point').forEach(point => {
    point.addEventListener('click', function() {
        const pointId = this.dataset.pointId;
        if (pointId) {
            openRecordModal(parseInt(pointId));
        }
    });
});
