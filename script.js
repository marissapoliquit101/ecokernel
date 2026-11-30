let processCounter = 1;
let processes = []; 
let runningProcess = null;
let isSimulationRunning = false;
let simulationInterval = null;
let currentTime = 0;
let ganttData = []; 
let historySnapshots = []; 
let currentSnapshotIndex = -1; 
let isReplaying = false;
let replayInterval = null; 
let completedProcesses = []; 
let isStoryView = true; 
let residentBin = []; 

const processConfig = {
    "General": { burst: 5, priority: 1, facility: "Sanitary Landfill" },
    "Biodegradable": { burst: 7, priority: 3, facility: "Composting Facility" },
    "Recyclable": { burst: 10, priority: 2, facility: "Material Recovery (MRF)" },
    "Hazardous": { burst: 12, priority: 4, facility: "TSD Facility" }
};

// Mapping for the Facility Page Headers
const facilityHeaders = {
    "Story": {
        "general": "🗑️ Sanitary Landfill",
        "biodegradable": "🍌 Composting Facility",
        "recyclable": "♻️ Material Recovery",
        "hazardous": "☢️ TSD Facility"
    },
    "OS": {
        "general": "I/O Device 1 (Landfill)",
        "biodegradable": "I/O Device 2 (Composter)",
        "recyclable": "I/O Device 3 (MRF)",
        "hazardous": "I/O Device 4 (TSD)"
    }
};

const emojiMap = { "General": "🗑️", "Biodegradable": "🍌", "Recyclable": "♻️", "Hazardous": "☢️" };

// --- PAGE ROUTING ---
function switchPage(pageId) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active-page'));
    document.getElementById(pageId).classList.add('active-page');
    
    document.querySelectorAll('.nav-links button').forEach(b => b.classList.remove('active'));
    if(pageId === 'page-resident') document.getElementById('nav-resident').classList.add('active');
    if(pageId === 'page-truck') document.getElementById('nav-truck').classList.add('active');
    if(pageId === 'page-facility') {
        document.getElementById('nav-facility').classList.add('active');
        renderFacilities();
    }
}

// --- DUAL VIEW TOGGLE ---
function toggleView() {
    isStoryView = !isStoryView;
    document.getElementById('view-toggle-btn').innerText = isStoryView ? "Switch to OS View 💻" : "Switch to Story View 🌳";
    
    const indicator = document.getElementById('mode-indicator');
    if (isStoryView) {
        indicator.innerText = "User Mode 👤";
        indicator.className = "mode-user";
    } else {
        indicator.innerText = "Kernel Mode ⚙️";
        indicator.className = "mode-kernel";
    }

    if (isStoryView) {
        document.getElementById('story-resident').classList.remove('hidden');
        document.getElementById('os-resident').classList.add('hidden');
    } else {
        document.getElementById('story-resident').classList.add('hidden');
        document.getElementById('os-resident').classList.remove('hidden');
    }

    updateUI();
    renderFacilities(); // Re-render facilities when view changes
}

// --- PAGE 1: USER MODE ---
function addToCart() {
    const type = document.getElementById('waste-type').value;
    const count = parseInt(document.getElementById('sack-count').value);
    
    for(let i=0; i<count; i++) {
        residentBin.push(type);
    }
    renderCart();
}

function renderCart() {
    const cartDiv = document.getElementById('resident-cart');
    cartDiv.innerHTML = '';
    if (residentBin.length === 0) {
        cartDiv.innerHTML = '<p style="color: #999; font-size: 0.9rem;">Your bin is empty.</p>';
        return;
    }
    
    residentBin.forEach((type, index) => {
        const item = document.createElement('div');
        item.className = `truck-icon color-${type.toLowerCase()}`;
        item.style.color = 'white';
        item.innerHTML = `${emojiMap[type]} ${type} Waste <button onclick="removeFromCart(${index})" style="background:transparent; border:none; color:white; padding:0; margin:0 0 0 5px; font-size:12px; cursor:pointer;">❌</button>`;
        cartDiv.appendChild(item);
    });
}

function removeFromCart(index) {
    residentBin.splice(index, 1);
    renderCart();
}

function submitBin() {
    if (residentBin.length === 0) {
        alert("Your bin is empty! Add some waste first.");
        return;
    }
    
    residentBin.forEach(type => {
        createProcess(type);
    });
    
    residentBin = []; 
    renderCart();
    switchPage('page-truck'); 
}

function sysCallCreate() {
    const type = document.getElementById('os-waste-type').value;
    createProcess(type);
    switchPage('page-truck');
}

// --- PAGE 2: SCHEDULER LOGIC ---
function createProcess(specificType) {
    const truckID = `PID-${processCounter++}`;
    const config = processConfig[specificType];

    const newProcess = {
        pid: truckID, 
        type: specificType,
        facility: config.facility,
        state: "Ready",
        priority: config.priority,
        burstTime: config.burst,
        remainingTime: config.burst,
        arrivalTime: currentTime, 
        responseTime: null,
        colorClass: `color-${specificType.toLowerCase()}`,
        threads: [ 
            { tid: `${truckID}-T1`, resource: "Shared: Conveyor Belt" }, 
            { tid: `${truckID}-T2`, resource: "Private: Sorting Tool" } 
        ]
    };

    processes.push(newProcess);
    logToKernel(`SYS_CALL: Created Process ${newProcess.pid} (${specificType}) with 2 Threads.`);
    saveSnapshot(); 
    updateUI();
}

function terminateProcess(pid) {
    processes = processes.filter(p => p.pid !== pid);
    logToKernel(`SYS_CALL: Terminated Process ${pid}.`);
    saveSnapshot();
    updateUI();
}

function updateUI() {
    const readyQueueDiv = document.getElementById('ready-queue');
    const tableBody = document.querySelector('#pcb-table tbody');
    if (!readyQueueDiv || !tableBody) return;
    
    readyQueueDiv.innerHTML = '';
    tableBody.innerHTML = '';

    // UPDATE HEADERS BASED ON VIEW
    if (isStoryView) {
        document.getElementById('queue-header').innerText = "🚛 Waiting Trucks (Line at Gate)";
        document.getElementById('cpu-header').innerText = "⚙️ Incoming Truck (Conveyor Belt)";
        document.getElementById('th-pid').innerText = "Truck Number";
        document.getElementById('th-type').innerText = "Waste Type";
    } else {
        document.getElementById('queue-header').innerText = "📋 Ready Queue (Processes)";
        document.getElementById('cpu-header').innerText = "💻 CPU (Currently Processing)";
        document.getElementById('th-pid').innerText = "PID / TID";
        document.getElementById('th-type').innerText = "Type";
    }

    // RENDER READY QUEUE TRUCKS
    processes.forEach(p => {
        const truckDiv = document.createElement('div');
        truckDiv.className = 'truck-icon';
        
        if (isStoryView) {
            truckDiv.innerHTML = `<span style="font-size: 1.2rem;">${emojiMap[p.type]}</span><span>${p.type} Waste</span>`;
        } else {
            truckDiv.innerHTML = `<span>${p.pid}</span><span style="font-size:0.75rem;">Prio: ${p.priority}</span>`;
        }
        
        truckDiv.onclick = () => showWhy(p);
        readyQueueDiv.appendChild(truckDiv);
    });

    // RENDER RUNNING PROCESS
    if (runningProcess) {
        const runningDivUI = document.createElement('div');
        if (isStoryView) {
            runningDivUI.className = 'facility-animation';
            runningDivUI.style.background = "#2e4a2b";
            runningDivUI.innerHTML = `🚛 Heading to ${runningProcess.facility}...<br>(${runningProcess.remainingTime}s left)`;
        } else {
            runningDivUI.className = 'truck-icon running-truck';
            runningDivUI.innerHTML = `<span>Running: ${runningProcess.pid}</span>`;
        }
        document.getElementById('running-process').innerHTML = '';
        document.getElementById('running-process').appendChild(runningDivUI);
    } else {
        document.getElementById('running-process').innerHTML = '<p style="color:#999; font-size:0.8rem;">CPU Idle</p>';
    }

    // RENDER TABLE
    const allDisplayed = runningProcess ? [runningProcess, ...processes] : processes;
    allDisplayed.forEach(p => {
        let stateInfo = p.state;
        if (isStoryView) {
            stateInfo = p.state === "Ready" ? "In Line" : (p.state === "Running" ? "Processing" : "Disposed");
        }
        
        let displayId = p.pid;
        if (isStoryView) {
            displayId = p.pid.replace("PID-", "Truck ");
        }

        const row = document.createElement('tr');
        row.innerHTML = `
            <td>${displayId}</td>
            <td>${p.type}</td>
            <td>${p.arrivalTime}</td>
            <td>${p.priority}</td>
            <td>${stateInfo}</td>
            <td>${p.remainingTime}s</td>
            <td><button onclick="terminateProcess('${p.pid}')" style="background:#e57373; padding:2px 8px; font-size:0.7rem;">Terminate</button></td>
        `;
        tableBody.appendChild(row);
    });

    renderGanttChart();
    calculateStats();
}

function stepSim() {
    if (isReplaying) return; 

    if (runningProcess === null && processes.length > 0) {
        const algo = document.getElementById('scheduler-select').value;
        if (algo === "SJF") processes.sort((a, b) => a.burstTime - b.burstTime);
        else if (algo === "Priority") processes.sort((a, b) => b.priority - a.priority); 
        else if (algo === "FCFS") processes.sort((a, b) => a.arrivalTime - b.arrivalTime);

        runningProcess = processes.shift();
        runningProcess.state = "Running";
        if (runningProcess.responseTime === null) runningProcess.responseTime = currentTime;
        logToKernel(`Context Switch: ${runningProcess.pid} entered CPU.`);
    }

    if (runningProcess) {
        runningProcess.remainingTime -= 1;
        currentTime += 1;

        let lastBlock = ganttData[ganttData.length - 1];
        if (lastBlock && lastBlock.pid === runningProcess.pid) {
            lastBlock.time += 1;
        } else {
            ganttData.push({ pid: runningProcess.pid, type: runningProcess.type, colorClass: runningProcess.colorClass, time: 1 });
        }

        if (runningProcess.remainingTime <= 0) {
            logToKernel(`I/O Request: ${runningProcess.pid} finished CPU, sent to ${runningProcess.facility}.`);
            runningProcess.state = "Terminated";
            runningProcess.terminationTime = currentTime;
            completedProcesses.push(runningProcess);
            runningProcess = null;
            renderFacilities(); // Update facility page instantly
        } else {
            const algo = document.getElementById('scheduler-select').value;
            if (algo === "RR") {
                const quantum = parseInt(document.getElementById('quantum-input').value);
                const timeSpent = (runningProcess.burstTime - runningProcess.remainingTime) % quantum;
                if (timeSpent === 0) {
                    logToKernel(`Context Switch: Quantum expired for ${runningProcess.pid}.`);
                    runningProcess.state = "Ready";
                    processes.push(runningProcess); 
                    runningProcess = null;
                }
            }
        }
    }
    saveSnapshot(); 
    updateUI();
}

// --- PAGE 3: FACILITIES ---
function renderFacilities() {
    const types = ["general", "biodegradable", "recyclable", "hazardous"];
    
    types.forEach(type => {
        const container = document.getElementById(`fac-${type}`);
        if(!container) return;
        container.innerHTML = ""; 
        
        // 1. UPDATE THE HEADERS (H3) BASED ON DUAL VIEW
        const headerElement = container.parentElement.querySelector('h3');
        if (headerElement) {
            if (isStoryView) {
                headerElement.innerText = facilityHeaders["Story"][type];
            } else {
                headerElement.innerText = facilityHeaders["OS"][type];
            }
        }

        // 2. UPDATE THE ITEMS INSIDE
        const wasteOfType = completedProcesses.filter(w => w.type.toLowerCase() === type);
        if (wasteOfType.length === 0) {
            container.innerHTML = "<p style='color:#999; font-size:0.8rem;'>Empty</p>";
        } else {
            // Create a counter to track how many of this waste type we have (e.g., Hazardous 1, Hazardous 2)
            let typeCounter = 1;
            wasteOfType.forEach(w => {
                const div = document.createElement('div');
                div.className = `truck-icon color-${type}`;
                div.style.color = "white";
                
                if (isStoryView) {
                    // STORY VIEW: Show "Hazardous Waste 1" etc.
                    div.innerText = `${w.type} ${typeCounter}`;
                    typeCounter++;
                } else {
                    // OS VIEW: Show "PID-1"
                    div.innerText = w.pid;
                }
                container.appendChild(div);
            });
        }
    });
}

// --- UTILITIES & STATS ---
function renderGanttChart() {
    const ganttDiv = document.getElementById('gantt-chart');
    if (!ganttDiv) return;
    ganttDiv.innerHTML = ''; 
    let totalTime = ganttData.reduce((sum, block) => sum + block.time, 0);
    if (totalTime === 0) return; 

    ganttData.forEach(block => {
        const bar = document.createElement('div');
        bar.className = `gantt-bar ${block.colorClass}`;
        bar.style.width = `${(block.time / totalTime) * 100}%`; 
        if ((block.time / totalTime) * 100 > 5) {
            bar.innerText = isStoryView ? block.pid.replace("PID-", "T-") : block.pid;
        }
        ganttDiv.appendChild(bar);
    });
}

function calculateStats() {
    if (completedProcesses.length === 0) return;
    let totalWait = 0, totalTurn = 0, totalResp = 0;
    completedProcesses.forEach(p => {
        const turn = (p.terminationTime - p.arrivalTime);
        totalTurn += turn;
        totalWait += (turn - p.burstTime);
        totalResp += (p.responseTime - p.arrivalTime);
    });
    document.getElementById('avg-wait').innerText = (totalWait / completedProcesses.length).toFixed(1) + "s";
    document.getElementById('avg-turn').innerText = (totalTurn / completedProcesses.length).toFixed(1) + "s";
    document.getElementById('avg-resp').innerText = (totalResp / completedProcesses.length).toFixed(1) + "s";
}

function saveSnapshot() {
    const snapshot = { processes: JSON.parse(JSON.stringify(processes)), runningProcess: runningProcess ? JSON.parse(JSON.stringify(runningProcess)) : null, ganttData: JSON.parse(JSON.stringify(ganttData)), completedProcesses: JSON.parse(JSON.stringify(completedProcesses)), currentTime: currentTime };
    historySnapshots = historySnapshots.slice(0, currentSnapshotIndex + 1);
    historySnapshots.push(snapshot);
    currentSnapshotIndex++;
}

function rewindTime() {
    if (isSimulationRunning) pauseSim();
    if (currentSnapshotIndex > 0) {
        isReplaying = true;
        currentSnapshotIndex--;
        loadSnapshot(historySnapshots[currentSnapshotIndex]);
    }
}

function replayTime() {
    if (isSimulationRunning) pauseSim();
    if (currentSnapshotIndex >= historySnapshots.length - 1) return;
    if (replayInterval) clearInterval(replayInterval);
    replayInterval = setInterval(() => {
        if (currentSnapshotIndex < historySnapshots.length - 1) {
            currentSnapshotIndex++;
            loadSnapshot(historySnapshots[currentSnapshotIndex]);
        } else {
            clearInterval(replayInterval);
            isReplaying = false;
        }
    }, 500);
}

function loadSnapshot(snapshot) {
    processes = snapshot.processes;
    runningProcess = snapshot.runningProcess;
    ganttData = snapshot.ganttData;
    completedProcesses = snapshot.completedProcesses;
    currentTime = snapshot.currentTime;
    updateUI();
    renderFacilities(); // Update facilities on rewind/replay
}

function startSim() {
    if (isSimulationRunning || isReplaying) return;
    isSimulationRunning = true;
    simulationInterval = setInterval(() => { stepSim(); if (processes.length === 0 && runningProcess === null) pauseSim(); }, 1000); 
}

function pauseSim() { isSimulationRunning = false; clearInterval(simulationInterval); }

function resetSim() {
    pauseSim(); if (replayInterval) clearInterval(replayInterval);
    processes = []; runningProcess = null; processCounter = 1; currentTime = 0;
    ganttData = []; historySnapshots = []; currentSnapshotIndex = -1; completedProcesses = []; isReplaying = false;
    document.getElementById('kernel-log').innerHTML = '';
    document.getElementById('avg-wait').innerText = "0s"; document.getElementById('avg-turn').innerText = "0s"; document.getElementById('avg-resp').innerText = "0s";
    saveSnapshot(); updateUI(); renderFacilities();
}

function showWhy(process) {
    const explainer = document.getElementById('why-explainer');
    const text = document.getElementById('why-text');
    text.innerHTML = `<strong>${process.pid} (${process.type})</strong><br>Arrival: ${process.arrivalTime}<br>Burst: ${process.burstTime}s<br>Priority: ${process.priority}<br><em>Facility:</em> ${process.facility}`;
    explainer.classList.remove('hidden');
    setTimeout(() => explainer.classList.add('hidden'), 4000);
}

function logToKernel(message) {
    const logDiv = document.getElementById('kernel-log');
    if(!logDiv) return;
    logDiv.innerHTML += `[Tick ${currentTime}] ${message}<br>`;
    logDiv.scrollTop = logDiv.scrollHeight;
}

saveSnapshot();