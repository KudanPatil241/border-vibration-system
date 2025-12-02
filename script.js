// ============================================
// ✅ CONFIGURATION & GLOBAL VARIABLES
// ============================================
const THRESHOLD = 800;  // Matches ESP32 threshold
const WEATHER_API_KEY = "d3652a22b86dff6b2b892fa2330a134a";

const ALERT_EXPIRE_TIME = 300000; // 5 minutes
const MAX_RECONNECT_ATTEMPTS = 3;
const MIN_ALERT_INTERVAL = 3000; // 3 seconds between same sensor alerts

let intrusionCount = 0;
let alerts = [];
let sensorAlertCounts = [0, 0, 0];
let isConnected = false;
let port = null;
let reader = null;
let startTime = Date.now();
let reconnectAttempts = 0;
let lastAlertTime = [0, 0, 0]; // Track last alert per sensor

// ============================================
// CHARTS INITIALIZATION
// ============================================
const mainCtx = document.getElementById('mainChart').getContext('2d');
const mainChart = new Chart(mainCtx, {
    type: 'line',
    data: {
        labels: [],
        datasets: [
            {
                label: 'Sensor 1 - North',
                data: [],
                borderColor: '#ef4444',
                backgroundColor: 'rgba(239, 68, 68, 0.1)',
                borderWidth: 3,
                tension: 0.4,
                fill: true,
                pointRadius: 0
            },
            {
                label: 'Sensor 2 - Central',
                data: [],
                borderColor: '#3b82f6',
                backgroundColor: 'rgba(59, 130, 246, 0.1)',
                borderWidth: 3,
                tension: 0.4,
                fill: true,
                pointRadius: 0
            },
            {
                label: 'Sensor 3 - South',
                data: [],
                borderColor: '#f97316',
                backgroundColor: 'rgba(249, 115, 22, 0.1)',
                borderWidth: 3,
                tension: 0.4,
                fill: true,
                pointRadius: 0
            }
        ]
    },
    options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
            legend: {
                display: true,
                labels: {
                    font: { size: 12, family: 'Inter', weight: '700' },
                    padding: 12,
                    usePointStyle: true
                }
            }
        },
        scales: {
            y: {
                beginAtZero: true,
                max: 2500,
                grid: { color: 'rgba(0, 0, 0, 0.05)' },
                ticks: { font: { size: 11, family: 'Inter' } }
            },
            x: {
                grid: { display: false },
                ticks: { maxTicksLimit: 12, font: { size: 11, family: 'Inter' } }
            }
        }
    }
});

const barCtx = document.getElementById('barChart').getContext('2d');
const barChart = new Chart(barCtx, {
    type: 'bar',
    data: {
        labels: ['00:00', '04:00', '08:00', '12:00', '16:00', '20:00'],
        datasets: [{
            label: 'Detections',
            data: [0, 0, 0, 0, 0, 0],
            backgroundColor: '#3b82f6',
            borderRadius: 6
        }]
    },
    options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { 
            legend: { display: false },
            tooltip: {
                callbacks: {
                    label: function(context) {
                        return 'Detections: ' + context.parsed.y;
                    }
                }
            }
        },
        scales: {
            y: {
                beginAtZero: true,
                ticks: { 
                    stepSize: 1,
                    font: { size: 11, family: 'Inter' }
                },
                grid: { color: 'rgba(0, 0, 0, 0.05)' }
            },
            x: {
                grid: { display: false },
                ticks: { font: { size: 11, family: 'Inter' } }
            }
        }
    }
});

const pieCtx = document.getElementById('pieChart').getContext('2d');
const pieChart = new Chart(pieCtx, {
    type: 'doughnut',
    data: {
        labels: ['North Zone', 'Central Zone', 'South Zone'],
        datasets: [{
            data: [0, 0, 0],
            backgroundColor: ['#ef4444', '#3b82f6', '#f97316'],
            borderWidth: 0
        }]
    },
    options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: {
                position: 'bottom',
                labels: {
                    font: { size: 12, family: 'Inter', weight: '700' },
                    padding: 16,
                    usePointStyle: true
                }
            },
            tooltip: {
                callbacks: {
                    label: function(context) {
                        const total = context.dataset.data.reduce((a, b) => a + b, 0);
                        const value = context.parsed;
                        const percentage = total > 0 ? ((value / total) * 100).toFixed(1) : 0;
                        return context.label + ': ' + value + ' (' + percentage + '%)';
                    }
                }
            }
        }
    }
});

// ============================================
// TOAST NOTIFICATION SYSTEM
// ============================================
function showToast(message, type = 'success') {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = `toast ${type} show`;
    
    setTimeout(() => {
        toast.classList.remove('show');
    }, 3000);
}

// ============================================
// DARK MODE FUNCTIONALITY
// ============================================
function toggleDarkMode() {
    document.body.classList.toggle('dark-mode');
    const isDark = document.body.classList.contains('dark-mode');
    localStorage.setItem('darkMode', isDark);
    showToast(isDark ? '🌙 Dark mode enabled' : '☀️ Light mode enabled', 'success');
    console.log(isDark ? '🌙 Dark mode enabled' : '☀️ Light mode enabled');
}

function loadThemePreference() {
    const isDark = localStorage.getItem('darkMode') === 'true';
    if (isDark) {
        document.body.classList.add('dark-mode');
    }
}

// ============================================
// TIME & UPTIME FUNCTIONS
// ============================================
function updateTime() {
    const now = new Date();
    document.getElementById('time').textContent = now.toLocaleTimeString();
}

function updateUptime() {
    const elapsed = Date.now() - startTime;
    const hours = Math.floor(elapsed / 3600000);
    const minutes = Math.floor((elapsed % 3600000) / 60000);
    document.getElementById('uptime').textContent = `${hours}h ${minutes}m`;
}

// ============================================
// DATA VALIDATION
// ============================================
function isValidSensorData(val1, val2, val3) {
    return (
        !isNaN(val1) && val1 >= 0 && val1 <= 4095 &&
        !isNaN(val2) && val2 >= 0 && val2 <= 4095 &&
        !isNaN(val3) && val3 >= 0 && val3 <= 4095
    );
}

// ============================================
// SENSOR UPDATE FUNCTIONS
// ============================================
function updateSensor(num, value) {
    const sensor = document.getElementById(`sensor${num}`);
    const badge = document.getElementById(`badge${num}`);
    const val = document.getElementById(`val${num}`);
    const bar = document.getElementById(`bar${num}`);

    val.textContent = value;
    const percent = (value / 2500) * 100;
    bar.style.width = `${Math.min(percent, 100)}%`;

    if (value > THRESHOLD) {
        sensor.classList.remove('active');
        sensor.classList.add('danger');
        badge.classList.remove('normal');
        badge.classList.add('alert');
        badge.textContent = 'ALERT';
        addAlert(num, value);
    } else {
        sensor.classList.remove('danger');
        sensor.classList.add('active');
        badge.classList.remove('alert');
        badge.classList.add('normal');
        badge.textContent = 'NORMAL';
    }
}

// ============================================
// PRIORITY CALCULATION
// ============================================
function calculatePriority(value) {
    if (value > 2000) return { level: 'critical', label: 'CRITICAL', icon: '🔴' };
    if (value > 1500) return { level: 'high', label: 'HIGH', icon: '🟠' };
    if (value > 1000) return { level: 'medium', label: 'MEDIUM', icon: '🟡' };
    return { level: 'low', label: 'LOW', icon: '🟢' };
}

// ============================================
// ALERT MANAGEMENT (WITH DEBOUNCING)
// ============================================
function addAlert(sensor, value) {
    const now = Date.now();
    const locations = ['North Border Zone', 'Central Border Zone', 'South Border Zone'];
    
    // Debounce - prevent duplicate alerts from same sensor
    if (now - lastAlertTime[sensor - 1] < MIN_ALERT_INTERVAL) {
        console.log(`⏸️ Alert debounced for Sensor ${sensor} (${now - lastAlertTime[sensor - 1]}ms ago)`);
        return;
    }
    
    lastAlertTime[sensor - 1] = now;
    
    intrusionCount++;
    sensorAlertCounts[sensor - 1]++;
    
    document.getElementById('totalIntrusions').textContent = intrusionCount;
    
    updatePieChart();

    const priority = calculatePriority(value);

    alerts.unshift({
        id: now,
        sensor,
        value,
        location: locations[sensor - 1],
        time: new Date(),
        priority: priority.level,
        priorityLabel: priority.label,
        priorityIcon: priority.icon
    });

    document.getElementById('activeAlerts').textContent = alerts.length;
    
    renderAlerts();
    playAlert(sensor);
    updateBarChart();
    
    saveHistory();
    
    showToast(`⚡ Alert: Sensor ${sensor} - ${priority.label} Priority`, 'warning');
    console.log(`✅ Alert added: Sensor ${sensor}, Value: ${value}, Priority: ${priority.label}`);
}

function renderAlerts() {
    const list = document.getElementById('alertsList');
    
    if (alerts.length === 0) {
        list.innerHTML = `
            <div class="no-alerts">
                <div class="no-alerts-icon">✓</div>
                <div class="no-alerts-text">No active alerts. All zones secure.</div>
            </div>
        `;
        return;
    }

    list.innerHTML = alerts.map(a => `
        <div class="alert-item ${a.priority}">
            <div class="alert-content">
                <div class="alert-title">
                    ${a.priorityIcon} Intrusion Alert - Sensor ${a.sensor}
                    <span class="badge ${a.priority}">${a.priorityLabel}</span>
                </div>
                <div class="alert-info">High vibration detected: ${a.value} units</div>
                <div class="alert-meta">
                    <span>📍 ${a.location}</span>
                    <span>🕐 ${a.time.toLocaleTimeString()}</span>
                    <span>📅 ${a.time.toLocaleDateString()}</span>
                </div>
            </div>
            <button class="btn-clear" onclick="clearAlert(${a.id})">Clear</button>
        </div>
    `).join('');

    document.getElementById('lastUpdate').textContent = new Date().toLocaleTimeString();
}

function clearAlert(id) {
    alerts = alerts.filter(a => a.id !== id);
    document.getElementById('activeAlerts').textContent = alerts.length;
    renderAlerts();
    saveHistory();
    showToast('✅ Alert cleared', 'success');
}

function clearAllAlerts() {
    if (alerts.length === 0) {
        showToast('ℹ️ No alerts to clear', 'warning');
        return;
    }
    
    const count = alerts.length;
    alerts = [];
    document.getElementById('activeAlerts').textContent = 0;
    renderAlerts();
    saveHistory();
    showToast(`✅ ${count} alert(s) cleared`, 'success');
}

// ============================================
// AUTO-EXPIRE OLD ALERTS
// ============================================
function autoExpireAlerts() {
    const now = Date.now();
    const before = alerts.length;
    
    alerts = alerts.filter(a => (now - a.time.getTime()) < ALERT_EXPIRE_TIME);
    
    if (alerts.length !== before) {
        const expired = before - alerts.length;
        console.log(`🗑️ Auto-expired ${expired} old alert(s)`);
        renderAlerts();
        document.getElementById('activeAlerts').textContent = alerts.length;
        saveHistory();
    }
}
// ============================================
// 🌦️ WEATHER FUNCTION (OpenWeatherMap API)
// ============================================
async function updateWeather(city = "Delhi") {
  try {
    const res = await fetch(
      `https://api.openweathermap.org/data/2.5/weather?q=${city}&appid=${WEATHER_API_KEY}&units=metric`
    );

    const data = await res.json();

    if (data.cod !== 200) {
      showToast("❌ Weather not found", "error");
      console.error("Weather API error:", data);
      return;
    }

    const temp = data.main.temp;
    const condition = data.weather[0].main;
    const humidity = data.main.humidity;
    const wind = data.wind.speed;

    showToast(`🌤️ ${city}: ${temp}°C, ${condition}, 💧${humidity}%`, "success");
    console.log(`🌤️ Weather: ${temp}°C, ${condition}, Wind: ${wind} m/s`);
  } catch (error) {
    console.error("❌ Weather fetch error:", error);
    showToast("❌ Failed to fetch weather", "error");
  }
}


// ============================================
// HISTORY PERSISTENCE
// ============================================
function saveHistory() {
    const history = {
        alerts: alerts.map(a => ({
            ...a,
            time: a.time.toISOString()
        })),
        intrusionCount: intrusionCount,
        sensorAlertCounts: sensorAlertCounts,
        timestamp: Date.now()
    };
    localStorage.setItem('surveillanceHistory', JSON.stringify(history));
}

function loadHistory() {
    try {
        const data = localStorage.getItem('surveillanceHistory');
        if (data) {
            const history = JSON.parse(data);
            
            // Only load if less than 24 hours old
            if (Date.now() - history.timestamp < 86400000) {
                alerts = history.alerts.map(a => ({
                    ...a,
                    time: new Date(a.time)
                }));
                intrusionCount = history.intrusionCount || 0;
                sensorAlertCounts = history.sensorAlertCounts || [0, 0, 0];
                
                document.getElementById('totalIntrusions').textContent = intrusionCount;
                document.getElementById('activeAlerts').textContent = alerts.length;
                
                renderAlerts();
                updatePieChart();
                
                console.log('✅ History loaded:', alerts.length, 'alerts');
                showToast('📂 Previous session restored', 'success');
            } else {
                console.log('ℹ️ History too old, starting fresh');
                localStorage.removeItem('surveillanceHistory');
            }
        }
    } catch (error) {
        console.error('❌ Error loading history:', error);
    }
}

// ============================================
// ALERT SOUND
// ============================================
function playAlert(sensorNum) {
    try {
        const audio = new (window.AudioContext || window.webkitAudioContext)();
        const osc = audio.createOscillator();
        const gain = audio.createGain();
        
        osc.connect(gain);
        gain.connect(audio.destination);
        
        const frequencies = { 1: 880, 2: 660, 3: 440 };
        osc.frequency.value = frequencies[sensorNum] || 660;
        osc.type = 'sine';
        gain.gain.setValueAtTime(0.3, audio.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, audio.currentTime + 0.5);
        
        osc.start(audio.currentTime);
        osc.stop(audio.currentTime + 0.5);
        
        console.log(`🔊 Alert sound played for Sensor ${sensorNum}`);
    } catch (e) {
        console.log('Audio not available');
    }
}

// ============================================
// CHART UPDATE FUNCTIONS
// ============================================
function updatePieChart() {
    pieChart.data.datasets[0].data = [...sensorAlertCounts];
    pieChart.update();
    console.log('📊 Pie Chart Updated:', sensorAlertCounts);
}

function updateBarChart() {
    const hour = new Date().getHours();
    const idx = Math.floor(hour / 4);
    barChart.data.datasets[0].data[idx]++;
    barChart.update();
    console.log('📊 Bar Chart Updated');
}

function updateMainChart(val1, val2, val3) {
    const time = new Date().toLocaleTimeString('en-US', { 
        hour: '2-digit', 
        minute: '2-digit',
        second: '2-digit'
    });
    
    mainChart.data.labels.push(time);
    mainChart.data.datasets[0].data.push(val1);
    mainChart.data.datasets[1].data.push(val2);
    mainChart.data.datasets[2].data.push(val3);

    if (mainChart.data.labels.length > 60) {
        mainChart.data.labels.shift();
        mainChart.data.datasets[0].data.shift();
        mainChart.data.datasets[1].data.shift();
        mainChart.data.datasets[2].data.shift();
    }

    mainChart.update('none');
}

// ============================================
// EXPORT FUNCTIONS
// ============================================
function exportAlertsToCSV() {
    if (alerts.length === 0) {
        showToast('⚠️ No alerts to export!', 'warning');
        return;
    }

    let csv = 'Sensor,Location,Vibration Value,Priority,Date,Time\n';

    alerts.forEach(alert => {
        csv += `Sensor ${alert.sensor},`;
        csv += `"${alert.location}",`;
        csv += `${alert.value},`;
        csv += `${alert.priorityLabel},`;
        csv += `${alert.time.toLocaleDateString()},`;
        csv += `${alert.time.toLocaleTimeString()}\n`;
    });

    const blob = new Blob([csv], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `border_alerts_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);

    showToast('✅ Alerts exported to CSV', 'success');
    console.log('✅ Alerts exported to CSV');
}

function exportFullReport() {
    const report = {
        generated_at: new Date().toISOString(),
        total_intrusions: intrusionCount,
        active_alerts: alerts.length,
        sensor_breakdown: {
            north_zone: sensorAlertCounts[0],
            central_zone: sensorAlertCounts[1],
            south_zone: sensorAlertCounts[2]
        },
        alerts: alerts.map(a => ({
            sensor: a.sensor,
            location: a.location,
            value: a.value,
            priority: a.priorityLabel,
            timestamp: a.time.toISOString()
        })),
        system_info: {
            uptime_ms: Date.now() - startTime,
            threshold: THRESHOLD,
            version: '2.1'
        }
    };

    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `border_report_${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);

    showToast('✅ Full report exported', 'success');
    console.log('✅ Full report exported');
}

// ============================================
// AUTO-RECONNECT LOGIC
// ============================================
async function autoReconnect() {
    if (!isConnected && reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
        reconnectAttempts++;
        console.log(`🔄 Auto-reconnect attempt ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS}`);
        showToast(`🔄 Reconnecting... (${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})`, 'warning');
        
        await new Promise(resolve => setTimeout(resolve, 2000));
        
        try {
            await connectESP32();
        } catch (error) {
            console.error('Reconnect failed:', error);
        }
    } else if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
        showToast('❌ Auto-reconnect failed. Please reconnect manually.', 'error');
        reconnectAttempts = 0;
    }
}

// ============================================
// ESP32 CONNECTION
// ============================================
async function connectESP32() {
    const btn = document.getElementById('connectBtn');
    const status = document.getElementById('systemStatus');
    const statusText = status.querySelector('.status-text');

    if (isConnected) {
        try {
            if (reader) {
                await reader.cancel();
                reader = null;
            }
            if (port) {
                await port.close();
                port = null;
            }
            isConnected = false;
            btn.textContent = 'Connect ESP32';
            status.classList.remove('connected');
            statusText.textContent = 'Disconnected';
            document.getElementById('sensorsOnline').textContent = '0/3';
            
            for (let i = 1; i <= 3; i++) {
                updateSensor(i, 0);
            }
            
            showToast('✅ Disconnected from ESP32', 'success');
            console.log('✅ Disconnected from ESP32');
        } catch (error) {
            console.error('Disconnect error:', error);
            showToast('❌ Disconnect error', 'error');
        }
        return;
    }

    try {
        console.log('🔌 Requesting serial port...');
        
        if (!('serial' in navigator)) {
            showToast('❌ Web Serial API not supported! Use Chrome/Edge', 'error');
            alert('❌ Web Serial API not supported!\n\nPlease use Chrome or Edge browser.');
            console.error('Web Serial API not available');
            return;
        }

        port = await navigator.serial.requestPort();
        console.log('✅ Port selected');

        await port.open({ baudRate: 115200 });
        console.log('✅ Port opened successfully! Baud rate: 115200');

        isConnected = true;
        reconnectAttempts = 0;
        btn.textContent = 'Disconnect';
        status.classList.add('connected');
        statusText.textContent = 'ESP32 Connected';
        document.getElementById('sensorsOnline').textContent = '3/3';

        showToast('✅ ESP32 Connected Successfully!', 'success');
        readSerialData();

    } catch (error) {
        console.error('❌ Connection error:', error);
        
        if (error.name === 'NotFoundError') {
            showToast('❌ No port selected', 'error');
            alert('❌ No port selected!\n\nPlease select your ESP32 COM port and try again.');
        } else if (error.name === 'InvalidStateError') {
            showToast('❌ Port already in use', 'error');
            alert('❌ Port already in use!\n\nClose Arduino Serial Monitor and try again.');
        } else {
            showToast(`❌ Connection failed: ${error.message}`, 'error');
            alert(`❌ Connection failed!\n\nError: ${error.message}\n\nMake sure:\n✅ ESP32 is plugged in\n✅ Arduino Serial Monitor is CLOSED\n✅ Using Chrome or Edge browser`);
        }
    }
}

// ============================================
// SERIAL DATA READING
// ============================================
async function readSerialData() {
    try {
        const textDecoder = new TextDecoder();
        reader = port.readable.getReader();
        let buffer = '';

        console.log('📡 Starting to read data...');

        while (isConnected) {
            const { value, done } = await reader.read();
            
            if (done) {
                console.log('❌ Reader closed');
                break;
            }

            const text = textDecoder.decode(value);
            buffer += text;

            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const line of lines) {
                const trimmed = line.trim();
                
                if (trimmed.includes('Piezo1:')) {
                    const match = trimmed.match(/Piezo1:\s*(\d+)\s*\|\s*Piezo2:\s*(\d+)\s*\|\s*Piezo3:\s*(\d+)/);
                    
                    if (match) {
                        const val1 = parseInt(match[1]);
                        const val2 = parseInt(match[2]);
                        const val3 = parseInt(match[3]);

                        if (isValidSensorData(val1, val2, val3)) {
                            console.log(`📊 Sensors: ${val1}, ${val2}, ${val3}`);

                            updateSensor(1, val1);
                            updateSensor(2, val2);
                            updateSensor(3, val3);
                            updateMainChart(val1, val2, val3);
                        } else {
                            console.warn('⚠️ Invalid sensor data:', val1, val2, val3);
                        }
                    }
                }
                
                // Log calibration messages
                if (trimmed.includes('Calibrating') || trimmed.includes('Baseline') || trimmed.includes('System Ready')) {
                    console.log('🔧 ' + trimmed);
                    if (trimmed.includes('System Ready')) {
                        showToast('✅ ESP32 calibrated and ready', 'success');
                    }
                }
            }
        }

    } catch (error) {
        console.error('❌ Read error:', error);
        
        if (error.name === 'NetworkError') {
            showToast('❌ ESP32 disconnected!', 'error');
            alert('❌ ESP32 disconnected!\n\nDevice was unplugged or connection lost.');
        }
        
        isConnected = false;
        const btn = document.getElementById('connectBtn');
        const status = document.getElementById('systemStatus');
        btn.textContent = 'Connect ESP32';
        status.classList.remove('connected');
        status.querySelector('.status-text').textContent = 'Disconnected';
        document.getElementById('sensorsOnline').textContent = '0/3';
        
        for (let i = 1; i <= 3; i++) {
            updateSensor(i, 0);
        }
        
        autoReconnect();
        
    } finally {
        if (reader) {
            reader.releaseLock();
            reader = null;
        }
    }
}

// ============================================
// INITIALIZATION
// ============================================
loadThemePreference();
loadHistory();
setInterval(updateTime, 1000);
setInterval(updateUptime, 60000);
setInterval(autoExpireAlerts, 60000);
updateTime();
updateUptime();

window.connectESP32 = connectESP32;
window.toggleDarkMode = toggleDarkMode;
window.clearAlert = clearAlert;
window.clearAllAlerts = clearAllAlerts;
window.exportAlertsToCSV = exportAlertsToCSV;
window.exportFullReport = exportFullReport;

console.log('🚀 Border Surveillance System v2.1 Ready!');
console.log('✅ Threshold: ' + THRESHOLD);
console.log('✅ Alert Debounce: ' + MIN_ALERT_INTERVAL + 'ms');
console.log('📌 Click "Connect ESP32" button to start');
console.log('🔧 Wait for calibration after connecting');

function initFreeMap() {
  const map = L.map('map').setView([28.6139, 77.2090], 5);

  // Free OSM tiles
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18,
    attribution: '© OpenStreetMap contributors'
  }).addTo(map);

  // Example sensors
  const sensors = [
    { name: "Sensor 1 - North Border", lat: 30.3753, lng: 78.0897 },
    { name: "Sensor 2 - Central Border", lat: 28.7041, lng: 77.1025 },
    { name: "Sensor 3 - South Border", lat: 26.9124, lng: 75.7873 }
  ];

  sensors.forEach(s => {
    L.marker([s.lat, s.lng]).addTo(map).bindPopup(`<b>${s.name}</b><br>🛰 Active`);
  });

  console.log("✅ Free Leaflet map initialized");
}
window.addEventListener("load", initFreeMap);
