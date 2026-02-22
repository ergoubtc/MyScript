/**
 * Alpha123 空投日历 - 数据获取模块
 * 实时从 alpha123.uk 获取数据
 */

// API 基础URL (使用代理避免CORS)
const API_BASE = '/api';

// 时区助手
const TimeZoneHelper = {
    BEIJING_OFFSET: 8,
    
    getUserTimezoneOffset() {
        return -new Date().getTimezoneOffset() / 60;
    },
    
    isToday(dateObj) {
        const today = new Date();
        return dateObj.getDate() === today.getDate() &&
               dateObj.getMonth() === today.getMonth() &&
               dateObj.getFullYear() === today.getFullYear();
    },
    
    isTomorrow(dateObj) {
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        return dateObj.getDate() === tomorrow.getDate() &&
               dateObj.getMonth() === tomorrow.getMonth() &&
               dateObj.getFullYear() === tomorrow.getFullYear();
    },
    
    formatTime(dateObj) {
        return dateObj.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
    },
    
    convertBeijingToLocal(dateStr, timeStr, isPhase2 = false) {
        try {
            if (!dateStr || !timeStr) return { success: false };
            
            const beijingDateTime = new Date(`${dateStr}T${timeStr}:00+08:00`);
            if (isNaN(beijingDateTime.getTime())) return { success: false };
            
            let finalDateTime = new Date(beijingDateTime);
            if (isPhase2) {
                finalDateTime = new Date(beijingDateTime.getTime() + 18 * 60 * 60 * 1000);
            }
            
            return {
                success: true,
                date: finalDateTime.toISOString().split('T')[0],
                time: finalDateTime.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }),
                dateTime: finalDateTime,
                beijing_date: dateStr,
                beijing_time: timeStr
            };
        } catch (e) {
            console.error('时区转换错误:', e);
            return { success: false };
        }
    }
};

// 格式化数字
function formatAlphaUsersCount(raw) {
    const num = typeof raw === 'number' ? raw : parseFloat(raw);
    if (!isFinite(num) || num <= 0) return '-';
    const wan = num / 10000;
    const rounded = Math.round(wan * 10) / 10;
    const isInt = Math.abs(rounded - Math.round(rounded)) < 1e-9;
    return `${isInt ? Math.round(rounded) : rounded.toFixed(1)} 万`;
}

// 处理空投数据
function processAirdropData(airdrops) {
    if (!airdrops || !Array.isArray(airdrops)) return [];
    
    const nowTimestamp = Math.floor(Date.now() / 1000);
    
    return airdrops.map(airdrop => {
        const processed = { ...airdrop };
        
        if (airdrop.date && airdrop.time) {
            const isPhase2 = airdrop.phase === 2;
            const localTime = TimeZoneHelper.convertBeijingToLocal(airdrop.date, airdrop.time, isPhase2);
            
            if (localTime.success) {
                processed.beijing_date = airdrop.date;
                processed.beijing_time = airdrop.time;
                processed.date = localTime.date;
                processed.time = localTime.time;
                processed.dateTime = localTime.dateTime;
                
                // 检查是否过期
                const endTime = new Date(localTime.dateTime.getTime() + 24 * 60 * 60 * 1000);
                if (nowTimestamp > Math.floor(endTime.getTime() / 1000)) {
                    processed.expired = true;
                    processed.completed = true;
                }
            }
        }
        
        return processed;
    });
}

// 渲染空投表格
function renderAirdropTable(airdrops, containerId) {
    const tbody = document.getElementById(containerId);
    if (!tbody) return;
    
    if (!airdrops || airdrops.length === 0) {
        tbody.innerHTML = `
            <tr><td colspan="4" style="text-align: center; padding: 30px;">
                <div style="color: #76808F;">暂无数据</div>
            </td></tr>`;
        return;
    }
    
    tbody.innerHTML = airdrops.map(airdrop => {
        const token = airdrop.token || 'UNKNOWN';
        const name = airdrop.name || '未知项目';
        const points = airdrop.points || '-';
        const amount = airdrop.amount ? parseFloat(airdrop.amount).toFixed(airdrop.amount % 1 === 0 ? 0 : 2) : '-';
        
        // 处理时间显示
        let timeText = '待公布';
        if (airdrop.dateTime) {
            if (containerId === 'todayBody') {
                timeText = TimeZoneHelper.formatTime(airdrop.dateTime);
            } else {
                if (TimeZoneHelper.isTomorrow(airdrop.dateTime)) {
                    timeText = `明天 ${TimeZoneHelper.formatTime(airdrop.dateTime)}`;
                } else {
                    const month = airdrop.dateTime.getMonth() + 1;
                    const day = airdrop.dateTime.getDate();
                    timeText = `${month}月${day}日 ${TimeZoneHelper.formatTime(airdrop.dateTime)}`;
                }
            }
            if (airdrop.phase === 2) timeText += ' (二段)';
        } else if (airdrop.date) {
            timeText = airdrop.date;
        }
        
        // 状态图标
        let statusIcon = '';
        if (airdrop.completed || airdrop.expired) {
            statusIcon = '<i class="bi bi-check-circle-fill" style="color: #8A8A8A;"></i>';
        } else if (airdrop.type === 'grab') {
            statusIcon = '<i class="bi bi-lightning-fill" style="color: var(--grab-color);"></i>';
        }
        
        return `
            <tr>
                <td>
                    <div class="token-symbol">${token}</div>
                    <div class="token-fullname">${name}</div>
                </td>
                <td style="text-align: center;"><span class="points-badge">${points}</span></td>
                <td style="text-align: center;"><span class="points-badge">${amount}</span></td>
                <td>${timeText} ${statusIcon}</td>
            </tr>
        `;
    }).join('');
}

// 更新 Alpha 活跃人数
function updateAlphaStats(alphaCheckins) {
    const badge = document.getElementById('alphaMeta');
    const valueEl = document.getElementById('alphaCount');
    
    if (!badge || !valueEl || !alphaCheckins) return;
    
    const yesterday = alphaCheckins.find(item => item.key === 'yesterday');
    if (yesterday && yesterday.count) {
        valueEl.textContent = formatAlphaUsersCount(yesterday.count);
        badge.style.display = 'inline-flex';
    }
}

// 主加载函数
async function loadData(forceFresh = false) {
    const todayBody = document.getElementById('todayBody');
    const upcomingBody = document.getElementById('upcomingBody');
    
    // 显示加载中
    const loadingHtml = `
        <tr><td colspan="4" class="loading">
            <div class="spinner"></div><p>加载中...</p>
        </td></tr>`;
    if (todayBody) todayBody.innerHTML = loadingHtml;
    if (upcomingBody) upcomingBody.innerHTML = loadingHtml;
    
    try {
        const response = await fetch(`${API_BASE}/data?fresh=${forceFresh ? '1' : '0'}`);
        const data = await response.json();
        
        // 更新 Alpha 统计
        if (data.alpha_checkins) {
            updateAlphaStats(data.alpha_checkins);
        }
        
        // 处理空投数据
        if (data.airdrops && Array.isArray(data.airdrops)) {
            const processed = processAirdropData(data.airdrops);
            
            // 分类今日和未来空投
            const todayAirdrops = processed.filter(a => {
                if (a.dateTime) return TimeZoneHelper.isToday(a.dateTime);
                return false;
            });
            
            const upcomingAirdrops = processed.filter(a => {
                if (a.dateTime) return !TimeZoneHelper.isToday(a.dateTime) && a.dateTime > new Date();
                return false;
            });
            
            renderAirdropTable(todayAirdrops, 'todayBody');
            renderAirdropTable(upcomingAirdrops, 'upcomingBody');
        } else {
            renderAirdropTable([], 'todayBody');
            renderAirdropTable([], 'upcomingBody');
        }
    } catch (error) {
        console.error('加载数据失败:', error);
        const errorHtml = `
            <tr><td colspan="4" style="text-align: center; padding: 30px; color: #CF304A;">
                加载失败，请刷新重试
            </td></tr>`;
        if (todayBody) todayBody.innerHTML = errorHtml;
        if (upcomingBody) upcomingBody.innerHTML = errorHtml;
    }
}

// 初始化
document.addEventListener('DOMContentLoaded', () => {
    loadData(true);
    
    // 自动刷新 (10分钟)
    setInterval(() => loadData(true), 10 * 60 * 1000);
    
    // 刷新按钮
    const refreshBtn = document.getElementById('refreshButton');
    if (refreshBtn) {
        refreshBtn.addEventListener('click', () => {
            const icon = refreshBtn.querySelector('i');
            icon.style.animation = 'spin 1s linear';
            loadData(true).then(() => {
                setTimeout(() => icon.style.animation = '', 1000);
            });
        });
    }
});

// 添加旋转动画
const style = document.createElement('style');
style.textContent = `
    @keyframes spin {
        from { transform: rotate(0deg); }
        to { transform: rotate(360deg); }
    }
`;
document.head.appendChild(style);
