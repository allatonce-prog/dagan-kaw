
/* FitQuest MVC Core */

// --- STATE MANAGEMENT ---
const state = {
    view: 'view-home',
    mode: 'run', // run, walk, bike
    isQuestActive: false,
    stats: {
        distance: 0,
        time: 0,
        pace: 0
    },
    route: [],
    watchId: null,
    startTime: null,
    isReplay: false
};

// --- DOM ELEMENTS ---
const elements = {
    navBtns: document.querySelectorAll('.nav-btn'),
    views: document.querySelectorAll('.view'),
    modeBtns: document.querySelectorAll('.mode-btn'),
    btnStart: document.getElementById('btn-start-quest'),
    btnFinish: document.getElementById('btn-finish-quest'),
    mapContainer: document.getElementById('map-container'),
    hud: {
        dist: document.getElementById('hud-dist'),
        time: document.getElementById('hud-time'),
        pace: document.getElementById('hud-pace')
    }
};

// --- MAP MODULE ---
const MapModule = (() => {
    let map, pathPolyline, userMarker;

    const init = () => {
        if (map) return;

        // Initialize Leaflet
        map = L.map('map-container', { zoomControl: false }).setView([0, 0], 15);

        // Add Tile Layer (CartoDB Dark Matter)
        L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
            attribution: '&copy; OpenStreetMap &copy; CartoDB',
            subdomains: 'abcd',
            maxZoom: 20
        }).addTo(map);

        // Define Icons
        const heroIcon = L.divIcon({
            className: 'hero-marker',
            html: '<div style="background:#00f2ff; width:16px; height:16px; border-radius:50%; border:2px solid white; box-shadow:0 0 10px #00f2ff;"></div>',
            iconSize: [20, 20]
        });

        // Initialize Layers
        pathPolyline = L.polyline([], { color: '#00f2ff', weight: 4, opacity: 0.8 }).addTo(map);
        userMarker = L.marker([0, 0], { icon: heroIcon }); // Don't add yet
    };

    const updateLocation = (lat, lng) => {
        const latLng = [lat, lng];
        if (!map) init();

        map.setView(latLng); // Follow user

        if (!map.hasLayer(userMarker)) userMarker.addTo(map);
        userMarker.setLatLng(latLng);

        if (state.isQuestActive) {
            pathPolyline.addLatLng(latLng);
        }
    };

    const reset = () => {
        if (pathPolyline) pathPolyline.setLatLngs([]);
    };

    return { init, updateLocation, reset };
})();

// --- GPS & TRACKING LOGIC ---
const Tracker = (() => {
    const start = () => {
        if (!navigator.geolocation) return alert("GPS not supported");

        state.isQuestActive = true;
        state.startTime = Date.now();
        state.route = [];
        MapModule.init();
        MapModule.reset();

        // Update timer UI every second
        state.timerInterval = setInterval(updateHud, 1000);

        state.watchId = navigator.geolocation.watchPosition(
            (position) => {
                const { latitude, longitude, speed } = position.coords;
                // Add rudimentary filtering or collecting here
                const point = { lat: latitude, lng: longitude, speed, t: Date.now() };
                state.route.push(point);

                // Update Map
                MapModule.updateLocation(latitude, longitude);

                // Calculate Dist (Haversine simplified for stream)
                if (state.route.length > 1) {
                    const prev = state.route[state.route.length - 2];
                    const dist = getDistanceFromLatLonInKm(prev.lat, prev.lng, latitude, longitude);
                    state.stats.distance += dist;
                }
            },
            (err) => console.error(err),
            { enableHighAccuracy: true, maximumAge: 0 }
        );

        // Force initial locate
        navigator.geolocation.getCurrentPosition(pos => {
            MapModule.updateLocation(pos.coords.latitude, pos.coords.longitude);
        });
    };

    const stop = () => {
        state.isQuestActive = false;
        navigator.geolocation.clearWatch(state.watchId);
        clearInterval(state.timerInterval);

        // Points Calculation
        let msg = `Quest Complete! Distance: ${state.stats.distance.toFixed(2)}km`;

        if (state.isReplay) {
            msg += `\n\n⚠ PRACTICE MODE: No XP awarded for replaying this level.`;
        } else {
            // Simple XP logic
            const xpEarned = Math.floor(state.stats.distance * 100);
            msg += `\n\n🎉 +${xpEarned} XP Earned!`;
        }

        alert(msg);

        // Reset stats for next run
        state.stats.distance = 0;
        state.stats.time = 0;
        state.isReplay = false;
    };

    const updateHud = () => {
        const now = Date.now();
        const diff = now - state.startTime;
        const seconds = Math.floor(diff / 1000);

        // Format Time
        const m = Math.floor(seconds / 60).toString().padStart(2, '0');
        const s = (seconds % 60).toString().padStart(2, '0');
        elements.hud.time.textContent = `${m}:${s}`;

        // Format Dist
        elements.hud.dist.textContent = `${state.stats.distance.toFixed(2)} km`;

        // Format Pace (min/km)
        if (state.stats.distance > 0.1) { // Avoid spike at start
            const paceSeconds = seconds / state.stats.distance;
            const pM = Math.floor(paceSeconds / 60);
            const pS = Math.floor(paceSeconds % 60).toString().padStart(2, '0');
            elements.hud.pace.textContent = `${pM}:${pS} /km`;
        }
    };

    // Helper: Haversine
    function getDistanceFromLatLonInKm(lat1, lon1, lat2, lon2) {
        var R = 6371; // Radius of the earth in km
        var dLat = deg2rad(lat2 - lat1);
        var dLon = deg2rad(lon2 - lon1);
        var a =
            Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(deg2rad(lat1)) * Math.cos(deg2rad(lat2)) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
        var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        var d = R * c; // Distance in km
        return d;
    }

    function deg2rad(deg) { return deg * (Math.PI / 180); }

    return { start, stop };
})();

// --- LEVEL & PROGRESSION MODULE ---
const LevelManager = (() => {
    // Starting user state
    let currentUserLevel = 5; // e.g. User has beaten levels 1-4, currently on 5

    const DifficultyConfig = {
        baseDist: 1.0, // km
        increment: 0.2 // +200m per level
    };

    const getLevelData = (lvl) => {
        return {
            level: lvl,
            distance: (DifficultyConfig.baseDist + ((lvl - 1) * DifficultyConfig.increment)).toFixed(1),
            xp: lvl * 100,
            isLocked: lvl > currentUserLevel,
            isCompleted: lvl < currentUserLevel,
            isActive: lvl === currentUserLevel
        };
    };

    const renderRoadmap = (containerId) => {
        const container = document.getElementById(containerId);
        container.innerHTML = '';

        // Render from Level 1 up to (Current + 10) to see full history
        const startRender = 1;
        const endRender = currentUserLevel + 10;

        for (let i = startRender; i <= endRender; i++) {
            const data = getLevelData(i);
            const node = document.createElement('div');

            // Classes
            let classes = ['level-node'];
            if (data.isLocked) classes.push('locked');
            if (data.isCompleted) classes.push('completed');
            if (data.isActive) classes.push('active-level');
            node.className = classes.join(' ');

            // Content
            let label = "";
            if (data.isCompleted) label = '<div style="font-size:8px; color:#ffd700; margin-top:2px;">REPLAY</div>';

            node.innerHTML = `
                ${i}
                ${label}
                <div class="level-info">
                    <strong>Level ${i}</strong><br>
                    Goal: ${data.distance} km
                </div>
            `;

            // Click Handler (Active OR Completed handled here)
            if (!data.isLocked) {
                node.onclick = () => startLevel(data);
            }

            container.appendChild(node);
        }

        // Auto scroll to active level
        setTimeout(() => {
            const active = container.querySelector('.active-level');
            if (active) active.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 300);
    };

    const startLevel = (levelData) => {
        console.log("Starting Level:", levelData);
        // Pass target distance to Tracker/State
        state.targetDistance = parseFloat(levelData.distance);

        state.isReplay = levelData.isCompleted;

        // Switch to map
        switchView('view-map');
        Tracker.start();
        elements.btnFinish.classList.remove('hidden'); // Ensure finish button shows
        elements.navBtns.forEach(b => b.style.pointerEvents = 'none');
        elements.navBtns.forEach(b => b.style.opacity = '0.5');

        // Show Target HUD overlay or toast
        let title = `Starting Level ${levelData.level}`;
        let sub = `Target: ${levelData.distance} km`;
        if (state.isReplay) {
            title = `Replaying Level ${levelData.level}`;
            sub += `\n(Zero Points Mode)`;
        }

        alert(`${title}\n${sub}`);
    };

    return { renderRoadmap, currentUserLevel };
})();

// --- NAVIGATION & UI HANDLERS ---
const switchView = (targetId) => {
    // Update State
    state.view = targetId;

    // DOM Updates
    elements.views.forEach(el => el.classList.remove('active'));
    document.getElementById(targetId).classList.add('active');

    elements.navBtns.forEach(btn => {
        btn.classList.toggle('active', btn.dataset.target === targetId);
    });

    if (targetId === 'view-map') {
        MapModule.init();
        navigator.geolocation.getCurrentPosition(
            pos => MapModule.updateLocation(pos.coords.latitude, pos.coords.longitude),
            err => console.log('Location access waiting...')
        );
    }

    if (targetId === 'view-levels') {
        LevelManager.renderRoadmap('roadmap-path');
    }
};

// Event Listeners
elements.navBtns.forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.target));
});

elements.modeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
        elements.modeBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.mode = btn.dataset.mode;
    });
});

// START QUEST -> Goes to Roadmap now
elements.btnStart.addEventListener('click', () => {
    switchView('view-levels');
});

// Back Buttons
document.querySelectorAll('.back-btn').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.target));
});

elements.btnFinish.addEventListener('click', () => {
    Tracker.stop();
    elements.btnFinish.classList.add('hidden');
    elements.navBtns.forEach(b => b.style.pointerEvents = 'all');
    elements.navBtns.forEach(b => b.style.opacity = '1');
    switchView('view-home');
});

// Init
console.log("FitQuest Loaded. Ready.");
