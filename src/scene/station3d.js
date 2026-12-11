import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { escapeHtml } from "../api/client.js";
import { aqiBadgeMeta, computeAqi } from "../data/scenario11.js";
import { getTheme, onThemeChange } from "../theme.js";

const CAMERA_PRESETS = {
  overview: { pos: [4.9, 3.3, 5.4], target: [0.2, 0.9, 0] },
  lcd: { pos: [-0.2, 1.55, 2.85], target: [-0.35, 1.15, 0.7] },
  board: { pos: [2.2, 2.0, 2.45], target: [1.65, 0.42, 0.45] }
};

function setObjectNameRecursive(root, name) {
  root.userData.stationObjectName = name;
  root.traverse((child) => {
    child.userData.stationObjectName = name;
  });
}

function disposeObjectTree(root) {
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m.map) m.map.dispose();
        m.dispose();
      }
    }
  });
}

/**
 * Shared Three.js Environmental Monitoring Station (Scenario #11) & Custom .glb Viewer.
 * Used by both Web 1 (/dioramas/:id/view, /model) and Web 2 (/simulation).
 */
export class StationScene3D {
  constructor(container, { onObjectClick = null, onBackgroundClick = null, onObjectHover = null } = {}) {
    this.container = container;
    this.onObjectClick = onObjectClick;
    this.onBackgroundClick = onBackgroundClick;
    this.onObjectHover = onObjectHover;
    this.disposed = false;
    this.webglReady = false;
    this.hoveredObjectName = null;

    this.state = {
      pm25: 38.5,
      co2: 520,
      temp: 27.8,
      humidity: 64,
      aqi: 39,
      fanOn: false,
      ledOn: false,
      buzzerOn: false,
      buttonPressed: false,
      lcdLines: ["Tram Quan Trac  ", "PM:38 CO2:520   "],
      diMask: 0,
      doMask: 0,
      aiVolts: [0.25, 0.09, 1.83]
    };

    this.sceneType = "procedural";
    this.selectedObjectName = null;
    this.deviceStatesById = new Map();
    this.objectBindings = [];
    this.animationBindings = [];
    this.prevDeviceActive = new Map();

    // Animation internals
    this.themeMode = getTheme();
    this.clock = new THREE.Clock();
    this.rafId = null;
    this.cameraAnim = null;
    this.fanAngle = 0;
    this.fanVelocity = 0;
    this.buttonPressT = 0;
    this.buzzerPulseT = 0;
    this.lastLcdKey = "";

    // GLB internals
    this.glbGroup = null;
    this.mixer = null;
    this.clipActions = new Map();
    this.glbMaterials = new Map();

    this.#initRenderer();
  }

  #initRenderer() {
    const width = Math.max(300, this.container.clientWidth || 640);
    const height = Math.max(240, this.container.clientHeight || 400);

    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance" });
    } catch (err) {
      this.#mountFallbackNotice(err?.message || "WebGL không khả dụng trên trình duyệt này.");
      return;
    }

    this.webglReady = true;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    this.camera.position.set(...CAMERA_PRESETS.overview.pos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.set(...CAMERA_PRESETS.overview.target);
    this.controls.maxPolarAngle = Math.PI * 0.48;
    this.controls.minDistance = 1.4;
    this.controls.maxDistance = 16;

    this.#buildLightsAndGround();
    this.#buildProceduralStation();
    this.#applyTheme(this.themeMode);
    this.unsubTheme = onThemeChange((mode) => this.#applyTheme(mode));
    this.#bindPointerAndResize();
    this.#animate();
  }

  #applyTheme(mode = "light") {
    if (!this.scene) return;
    const isDark = mode === "dark";
    this.themeMode = isDark ? "dark" : "light";
    const bgHex = isDark ? "#0f172a" : "#b8cadc";
    this.scene.background = new THREE.Color(bgHex);
    this.scene.fog = new THREE.FogExp2(bgHex, isDark ? 0.018 : 0.014);
    if (this.padMat) {
      this.padMat.color.set(isDark ? "#1e293b" : "#475569");
    }
    if (this.padRimMat) {
      this.padRimMat.color.set(isDark ? "#0f172a" : "#334155");
    }
    if (this.gridLight) this.gridLight.visible = !isDark;
    if (this.gridDark) this.gridDark.visible = isDark;
  }

  #mountFallbackNotice(reason) {
    const notice = document.createElement("div");
    notice.className = "alert alert-warn";
    notice.style.margin = "1rem";
    notice.innerHTML = `<strong>Chế độ xem 3D tạm ẩn:</strong> ${escapeHtml(reason)}`;
    this.container.appendChild(notice);
  }

  #buildLightsAndGround() {
    this.hemiLight = new THREE.HemisphereLight("#ffffff", "#94a3b8", 1.15);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight("#fffaf0", 1.35);
    this.sunLight.position.set(5.5, 8.5, 5.2);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 24;
    this.sunLight.shadow.camera.left = -6;
    this.sunLight.shadow.camera.right = 6;
    this.sunLight.shadow.camera.top = 6;
    this.sunLight.shadow.camera.bottom = -6;
    this.scene.add(this.sunLight);

    const rim = new THREE.DirectionalLight("#bae6fd", 0.55);
    rim.position.set(-5, 3, -4);
    this.scene.add(rim);

    // Architectural dark-slate workbench base so both bright station & dust particles pop in Light/Dark modes
    this.padRimMat = new THREE.MeshStandardMaterial({ color: "#334155", roughness: 0.85, metalness: 0.15 });
    const padRim = new THREE.Mesh(new THREE.BoxGeometry(6.92, 0.08, 4.72), this.padRimMat);
    padRim.position.set(0.35, -0.14, 0);
    padRim.receiveShadow = true;
    this.scene.add(padRim);

    this.padMat = new THREE.MeshStandardMaterial({ color: "#475569", roughness: 0.78, metalness: 0.12 });
    const pad = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.16, 4.6), this.padMat);
    pad.position.set(0.35, -0.08, 0);
    pad.receiveShadow = true;
    this.scene.add(pad);

    this.gridLight = new THREE.GridHelper(6.6, 16, "#64748b", "#526075");
    this.gridLight.position.set(0.35, 0.005, 0);
    this.scene.add(this.gridLight);

    this.gridDark = new THREE.GridHelper(6.6, 16, "#3b4c6b", "#263349");
    this.gridDark.position.set(0.35, 0.005, 0);
    this.gridDark.visible = false;
    this.scene.add(this.gridDark);
  }

  #buildProceduralStation() {
    this.proceduralGroup = new THREE.Group();
    this.proceduralGroup.name = "WeatherStationRoot";

    const alumMat = new THREE.MeshStandardMaterial({ color: "#e2e8f0", metalness: 0.42, roughness: 0.34 });
    const frameMat = new THREE.MeshStandardMaterial({ color: "#334155", metalness: 0.5, roughness: 0.4 });
    const accentMat = new THREE.MeshStandardMaterial({ color: "#0284c7", metalness: 0.25, roughness: 0.45 });

    // 1. Main station kiosk body
    const kioskBase = new THREE.Mesh(new THREE.BoxGeometry(1.85, 1.85, 1.35), alumMat);
    kioskBase.position.set(-0.35, 0.925, 0);
    kioskBase.castShadow = true;
    kioskBase.receiveShadow = true;
    this.proceduralGroup.add(kioskBase);

    // Front trim frame
    const frontTrim = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.16, 1.42), frameMat);
    frontTrim.position.set(-0.35, 1.86, 0);
    frontTrim.castShadow = true;
    this.proceduralGroup.add(frontTrim);

    // Slanted rooftop solar panel
    const solarFrame = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.06, 1.25), frameMat);
    solarFrame.position.set(-0.35, 2.02, -0.05);
    solarFrame.rotation.x = 0.22;
    solarFrame.castShadow = true;
    this.proceduralGroup.add(solarFrame);

    const solarCells = new THREE.Mesh(
      new THREE.PlaneGeometry(1.62, 1.12),
      new THREE.MeshStandardMaterial({ color: "#1d4ed8", metalness: 0.75, roughness: 0.2 })
    );
    solarCells.position.set(-0.35, 2.055, -0.05);
    solarCells.rotation.x = -Math.PI / 2 + 0.22;
    this.proceduralGroup.add(solarCells);

    // Rooftop weather mast
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.95, 12), frameMat);
    mast.position.set(-1.02, 2.4, -0.38);
    mast.castShadow = true;
    this.proceduralGroup.add(mast);

    // 2. Station_LCD1602 (front panel 2x16 backlit canvas texture)
    this.lcdGroup = new THREE.Group();
    this.lcdGroup.name = "Station_LCD1602";
    const lcdBezel = new THREE.Mesh(
      new THREE.BoxGeometry(0.92, 0.44, 0.08),
      new THREE.MeshStandardMaterial({ color: "#0f172a", roughness: 0.5, metalness: 0.3 })
    );
    lcdBezel.position.set(-0.35, 1.28, 0.69);
    this.lcdGroup.add(lcdBezel);

    this.lcdCanvas = document.createElement("canvas");
    this.lcdCanvas.width = 512;
    this.lcdCanvas.height = 192;
    this.lcdCtx = this.lcdCanvas.getContext("2d");
    this.lcdTexture = new THREE.CanvasTexture(this.lcdCanvas);
    this.lcdTexture.colorSpace = THREE.SRGBColorSpace;
    this.#renderLcdCanvas(["Tram Quan Trac  ", "PM:38 CO2:520   "]);

    const lcdScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.8, 0.32),
      new THREE.MeshBasicMaterial({ map: this.lcdTexture })
    );
    lcdScreen.position.set(-0.35, 1.28, 0.735);
    this.lcdGroup.add(lcdScreen);
    setObjectNameRecursive(this.lcdGroup, "Station_LCD1602");
    this.proceduralGroup.add(this.lcdGroup);

    // 3. Station_Button (DI1 push button below LCD)
    this.buttonGroup = new THREE.Group();
    this.buttonGroup.name = "Station_Button";
    const btnCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 16), frameMat);
    btnCollar.rotation.x = Math.PI / 2;
    btnCollar.position.set(-0.35, 0.86, 0.7);
    this.buttonGroup.add(btnCollar);

    this.buttonCap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.065, 0.065, 0.06, 16),
      new THREE.MeshStandardMaterial({ color: "#ef4444", roughness: 0.35 })
    );
    this.buttonCap.rotation.x = Math.PI / 2;
    this.buttonCap.position.set(-0.35, 0.86, 0.725);
    this.buttonGroup.add(this.buttonCap);
    setObjectNameRecursive(this.buttonGroup, "Station_Button");
    this.proceduralGroup.add(this.buttonGroup);

    // 4. Station_DustSensor (PM2.5 AI1 optical chamber on left wall)
    this.dustGroup = new THREE.Group();
    this.dustGroup.name = "Station_DustSensor";
    const dustBody = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.38, 0.44), accentMat);
    dustBody.position.set(-1.38, 1.15, 0.18);
    dustBody.castShadow = true;
    this.dustGroup.add(dustBody);
    const dustIntake = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.11, 0.14, 16),
      new THREE.MeshStandardMaterial({ color: "#0f172a", roughness: 0.6 })
    );
    dustIntake.rotation.z = Math.PI / 2;
    dustIntake.position.set(-1.52, 1.15, 0.18);
    this.dustGroup.add(dustIntake);
    setObjectNameRecursive(this.dustGroup, "Station_DustSensor");
    this.proceduralGroup.add(this.dustGroup);

    // 5. Station_CO2Sensor (CO2 AI2 + exhaust stack)
    this.co2Group = new THREE.Group();
    this.co2Group.name = "Station_CO2Sensor";
    const co2Box = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.34, 0.38),
      new THREE.MeshStandardMaterial({ color: "#f59e0b", roughness: 0.4, metalness: 0.2 })
    );
    co2Box.position.set(-1.38, 0.62, -0.25);
    co2Box.castShadow = true;
    this.co2Group.add(co2Box);
    const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.55, 16), frameMat);
    chimney.position.set(-1.38, 1.02, -0.25);
    this.co2Group.add(chimney);
    setObjectNameRecursive(this.co2Group, "Station_CO2Sensor");
    this.proceduralGroup.add(this.co2Group);

    // 6. Station_DHT11 (Blue louvered Temp/Humidity housing)
    this.dhtGroup = new THREE.Group();
    this.dhtGroup.name = "Station_DHT11";
    const dhtMat = new THREE.MeshStandardMaterial({ color: "#0ea5e9", roughness: 0.4 });
    const dhtBox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.14), dhtMat);
    dhtBox.position.set(0.28, 1.32, 0.72);
    this.dhtGroup.add(dhtBox);
    for (let i = 0; i < 4; i++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.03, 0.17), frameMat);
      fin.position.set(0.28, 1.2 + i * 0.075, 0.73);
      this.dhtGroup.add(fin);
    }
    setObjectNameRecursive(this.dhtGroup, "Station_DHT11");
    this.proceduralGroup.add(this.dhtGroup);

    // 7. Station_PurifierFan (DO1 circular duct + 5-blade rotor + airflow rings)
    this.fanGroup = new THREE.Group();
    this.fanGroup.name = "Station_PurifierFan";
    const shroud = new THREE.Mesh(
      new THREE.CylinderGeometry(0.38, 0.38, 0.22, 24, 1, true),
      new THREE.MeshStandardMaterial({ color: "#1e293b", side: THREE.DoubleSide, metalness: 0.4, roughness: 0.4 })
    );
    shroud.rotation.z = Math.PI / 2;
    shroud.position.set(0.68, 1.24, 0);
    this.fanGroup.add(shroud);

    this.fanRotor = new THREE.Group();
    this.fanRotor.position.set(0.71, 1.24, 0);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.09, 16), accentMat);
    hub.rotation.z = Math.PI / 2;
    this.fanRotor.add(hub);
    const bladeMat = new THREE.MeshStandardMaterial({ color: "#38bdf8", roughness: 0.3, metalness: 0.25 });
    for (let i = 0; i < 5; i++) {
      const angle = (i / 5) * Math.PI * 2;
      const bladeWrap = new THREE.Group();
      bladeWrap.rotation.x = angle;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.28, 0.085), bladeMat);
      blade.position.y = 0.17;
      blade.rotation.y = 0.38;
      bladeWrap.add(blade);
      this.fanRotor.add(bladeWrap);
    }
    this.fanGroup.add(this.fanRotor);

    this.airflowRings = [];
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.24 + i * 0.04, 0.012, 8, 24),
        new THREE.MeshBasicMaterial({ color: "#38bdf8", transparent: true, opacity: 0 })
      );
      ring.rotation.y = Math.PI / 2;
      ring.position.set(0.92 + i * 0.22, 1.24, 0);
      this.airflowRings.push(ring);
      this.fanGroup.add(ring);
    }
    setObjectNameRecursive(this.fanGroup, "Station_PurifierFan");
    this.proceduralGroup.add(this.fanGroup);

    // 8. Station_AlertLED (DO2 rooftop AQI beacon)
    this.ledGroup = new THREE.Group();
    this.ledGroup.name = "Station_AlertLED";
    const beaconPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.12, 16), frameMat);
    beaconPedestal.position.set(0.25, 2.0, 0.35);
    this.ledGroup.add(beaconPedestal);

    this.beaconMat = new THREE.MeshStandardMaterial({
      color: "#22c55e",
      emissive: "#22c55e",
      emissiveIntensity: 0.25,
      roughness: 0.2
    });
    this.beaconDome = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 16), this.beaconMat);
    this.beaconDome.position.set(0.25, 2.12, 0.35);
    this.ledGroup.add(this.beaconDome);

    this.beaconLight = new THREE.PointLight("#ef4444", 0, 4.5);
    this.beaconLight.position.set(0.25, 2.25, 0.35);
    this.ledGroup.add(this.beaconLight);
    setObjectNameRecursive(this.ledGroup, "Station_AlertLED");
    this.proceduralGroup.add(this.ledGroup);

    // 9. Station_Buzzer (DO3 rooftop piezo horn + expanding sound-wave torus rings)
    this.buzzerGroup = new THREE.Group();
    this.buzzerGroup.name = "Station_Buzzer";
    this.buzzerMat = new THREE.MeshStandardMaterial({
      color: "#1e293b",
      emissive: "#ef4444",
      emissiveIntensity: 0
    });
    const buzzerBody = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.14, 18), this.buzzerMat);
    buzzerBody.position.set(-0.98, 2.04, 0.42);
    this.buzzerGroup.add(buzzerBody);

    this.soundRings = [];
    for (let i = 0; i < 3; i++) {
      const wave = new THREE.Mesh(
        new THREE.TorusGeometry(0.18, 0.015, 8, 24),
        new THREE.MeshBasicMaterial({ color: "#f97316", transparent: true, opacity: 0 })
      );
      wave.rotation.x = Math.PI / 2;
      wave.position.set(-0.98, 2.16, 0.42);
      this.soundRings.push(wave);
      this.buzzerGroup.add(wave);
    }
    setObjectNameRecursive(this.buzzerGroup, "Station_Buzzer");
    this.proceduralGroup.add(this.buzzerGroup);

    // 10. 3D ESP32 8DI/8DO/4AI Board beside station
    this.#buildEsp32Board();

    // 11. Animated PM2.5 Smog Particles & CO2 Gas Plume
    this.#buildAtmosphereParticles();

    this.scene.add(this.proceduralGroup);
  }

  #buildEsp32Board() {
    this.boardGroup = new THREE.Group();
    this.boardGroup.name = "ESP32_Board";
    this.boardGroup.position.set(1.65, 0.08, 0.45);

    const pcb = new THREE.Mesh(
      new THREE.BoxGeometry(1.55, 0.08, 1.15),
      new THREE.MeshStandardMaterial({ color: "#065f46", roughness: 0.45, metalness: 0.18 })
    );
    pcb.castShadow = true;
    pcb.receiveShadow = true;
    this.boardGroup.add(pcb);

    // ESP32 RF shield
    const espCan = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.1, 0.34),
      new THREE.MeshStandardMaterial({ color: "#cbd5e1", metalness: 0.85, roughness: 0.25 })
    );
    espCan.position.set(-0.35, 0.09, 0);
    this.boardGroup.add(espCan);

    // Terminal blocks
    const termMat = new THREE.MeshStandardMaterial({ color: "#0f172a", roughness: 0.6 });
    const termDi = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.1, 0.14), termMat);
    termDi.position.set(0, 0.09, -0.45);
    this.boardGroup.add(termDi);

    const termDo = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.1, 0.14), termMat);
    termDo.position.set(0, 0.09, 0.45);
    this.boardGroup.add(termDo);

    // 8 DI green LEDs, 8 DO red LEDs, 4 AI amber LEDs
    this.diLeds = [];
    this.doLeds = [];
    this.aiLeds = [];

    for (let i = 0; i < 8; i++) {
      const diMat = new THREE.MeshStandardMaterial({ color: "#064e3b", emissive: "#10b981", emissiveIntensity: 0.1 });
      const diLed = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 10), diMat);
      diLed.position.set(-0.52 + i * 0.15, 0.06, -0.3);
      this.diLeds.push(diMat);
      this.boardGroup.add(diLed);

      const doMat = new THREE.MeshStandardMaterial({ color: "#7f1d1d", emissive: "#ef4444", emissiveIntensity: 0.1 });
      const doLed = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 10), doMat);
      doLed.position.set(-0.52 + i * 0.15, 0.06, 0.3);
      this.doLeds.push(doMat);
      this.boardGroup.add(doLed);
    }

    for (let i = 0; i < 4; i++) {
      const aiMat = new THREE.MeshStandardMaterial({ color: "#78350f", emissive: "#f59e0b", emissiveIntensity: 0.2 });
      const aiLed = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 10), aiMat);
      aiLed.position.set(0.15 + i * 0.16, 0.06, 0);
      this.aiLeds.push(aiMat);
      this.boardGroup.add(aiLed);
    }

    setObjectNameRecursive(this.boardGroup, "ESP32_Board");
    this.proceduralGroup.add(this.boardGroup);
  }

  #createParticleTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, "rgba(255, 255, 255, 1)");
    grad.addColorStop(0.55, "rgba(255, 255, 255, 0.88)");
    grad.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  #buildAtmosphereParticles() {
    // PM2.5 dust haze particles around the kiosk
    const dustCount = 320;
    const dustPositions = new Float32Array(dustCount * 3);
    this.dustVelocities = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPositions[i * 3] = (Math.random() - 0.5) * 5.6;
      dustPositions[i * 3 + 1] = 0.25 + Math.random() * 2.9;
      dustPositions[i * 3 + 2] = (Math.random() - 0.5) * 4.2;
      this.dustVelocities[i * 3] = (Math.random() - 0.5) * 0.35;
      this.dustVelocities[i * 3 + 1] = (Math.random() - 0.5) * 0.15;
      this.dustVelocities[i * 3 + 2] = (Math.random() - 0.5) * 0.35;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPositions, 3));
    this.dustMaterial = new THREE.PointsMaterial({
      color: "#0284c7",
      map: this.#createParticleTexture(),
      size: 0.09,
      transparent: true,
      alphaTest: 0.04,
      opacity: 0.42,
      depthWrite: false,
      sizeAttenuation: true
    });
    this.dustPoints = new THREE.Points(dustGeo, this.dustMaterial);
    this.proceduralGroup.add(this.dustPoints);

    // CO2 exhaust plume rising from chimney (-1.38, 1.3, -0.25)
    const co2Count = 70;
    const co2Positions = new Float32Array(co2Count * 3);
    for (let i = 0; i < co2Count; i++) {
      const h = Math.random() * 1.4;
      co2Positions[i * 3] = -1.38 + (Math.random() - 0.5) * (0.14 + h * 0.22);
      co2Positions[i * 3 + 1] = 1.3 + h;
      co2Positions[i * 3 + 2] = -0.25 + (Math.random() - 0.5) * (0.14 + h * 0.22);
    }
    const co2Geo = new THREE.BufferGeometry();
    co2Geo.setAttribute("position", new THREE.BufferAttribute(co2Positions, 3));
    this.co2Material = new THREE.PointsMaterial({
      color: "#475569",
      map: this.#createParticleTexture(),
      size: 0.11,
      transparent: true,
      alphaTest: 0.04,
      opacity: 0.32,
      depthWrite: false,
      sizeAttenuation: true
    });
    this.co2Points = new THREE.Points(co2Geo, this.co2Material);
    this.proceduralGroup.add(this.co2Points);
  }

  #renderLcdCanvas(lines = []) {
    if (!this.lcdCtx || !this.lcdTexture) return;
    const l1 = String(lines[0] ?? "").slice(0, 16).padEnd(16, " ");
    const l2 = String(lines[1] ?? "").slice(0, 16).padEnd(16, " ");
    const key = `${l1}|${l2}`;
    if (key === this.lastLcdKey) return;
    this.lastLcdKey = key;

    const ctx = this.lcdCtx;
    ctx.fillStyle = "#14532d";
    ctx.fillRect(0, 0, 512, 192);
    ctx.strokeStyle = "#22c55e";
    ctx.lineWidth = 6;
    ctx.strokeRect(6, 6, 500, 180);

    // Subtle 2x16 cell grid
    ctx.fillStyle = "rgba(187, 247, 208, 0.08)";
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 16; col++) {
        ctx.fillRect(20 + col * 29.5, 22 + row * 78, 25, 64);
      }
    }

    ctx.fillStyle = "#bef264";
    ctx.font = 'bold 40px "JetBrains Mono", monospace';
    ctx.textBaseline = "middle";
    ctx.fillText(l1, 24, 56);
    ctx.fillText(l2, 24, 134);
    this.lcdTexture.needsUpdate = true;
  }

  #getInteractiveGroups() {
    return [
      this.dustGroup,
      this.co2Group,
      this.dhtGroup,
      this.buttonGroup,
      this.lcdGroup,
      this.fanGroup,
      this.ledGroup,
      this.buzzerGroup,
      this.boardGroup
    ].filter(Boolean);
  }

  #pickObjectAtClientPos(clientX, clientY) {
    if (!this.webglReady || !this.renderer?.domElement) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const targetRoot = this.sceneType === "glb" && this.glbGroup ? this.glbGroup : this.proceduralGroup;
    if (!targetRoot) return null;
    const hits = this.raycaster.intersectObjects(targetRoot.children, true);
    for (const hit of hits) {
      const objName =
        this.sceneType === "glb"
          ? hit.object.name || hit.object.parent?.name
          : hit.object.userData?.stationObjectName;
      if (objName) return objName;
    }
    return null;
  }

  #applyHighlightScales() {
    if (this.sceneType === "glb") return;
    for (const grp of this.#getInteractiveGroups()) {
      const isSelected = grp.name === this.selectedObjectName;
      const isHovered = grp.name === this.hoveredObjectName;
      grp.scale.setScalar(isSelected ? 1.08 : isHovered ? 1.04 : 1.0);
    }
  }

  #bindPointerAndResize() {
    this.raycaster = new THREE.Raycaster();
    this.pointerDownPos = null;

    this._onPointerDown = (e) => {
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    this._onPointerMove = (e) => {
      if (!this.webglReady || (!this.onObjectClick && !this.onObjectHover)) return;
      const objName = this.#pickObjectAtClientPos(e.clientX, e.clientY);
      if (this.renderer?.domElement) {
        this.renderer.domElement.style.cursor = objName ? "pointer" : "grab";
      }
      if (objName !== this.hoveredObjectName) {
        this.hoveredObjectName = objName;
        this.#applyHighlightScales();
      }
      if (this.onObjectHover) {
        this.onObjectHover(objName, { clientX: e.clientX, clientY: e.clientY });
      }
    };

    this._onPointerUp = (e) => {
      if (!this.pointerDownPos || !this.webglReady) return;
      const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      this.pointerDownPos = null;
      if (dist > 6) return;

      const objName = this.#pickObjectAtClientPos(e.clientX, e.clientY);
      if (objName && this.onObjectClick) {
        this.onObjectClick(objName);
      } else if (!objName && this.onBackgroundClick) {
        this.onBackgroundClick();
      }
    };

    this.renderer.domElement.addEventListener("pointerdown", this._onPointerDown);
    this.renderer.domElement.addEventListener("pointermove", this._onPointerMove);
    this.renderer.domElement.addEventListener("pointerup", this._onPointerUp);

    this.resizeObserver = new ResizeObserver(() => {
      if (this.disposed || !this.webglReady) return;
      const w = Math.max(240, this.container.clientWidth);
      const h = Math.max(220, this.container.clientHeight);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h, false);
    });
    this.resizeObserver.observe(this.container);
  }

  setPreset(presetKey) {
    if (!this.webglReady) return;
    const preset = CAMERA_PRESETS[presetKey] || CAMERA_PRESETS.overview;
    this.cameraAnim = {
      fromPos: this.camera.position.clone(),
      toPos: new THREE.Vector3(...preset.pos),
      fromTarget: this.controls.target.clone(),
      toTarget: new THREE.Vector3(...preset.target),
      progress: 0
    };
  }

  focusObject(objectName) {
    if (!this.webglReady || !objectName) return;
    if (objectName === "ESP32_Board") {
      this.setPreset("board");
      return;
    }
    const targetGrp = this.#getInteractiveGroups().find((g) => g.name === objectName);
    if (!targetGrp) return;
    const box = new THREE.Box3().setFromObject(targetGrp);
    const center = new THREE.Vector3();
    box.getCenter(center);

    let offset = new THREE.Vector3(1.1, 0.8, 2.35);
    if (objectName === "Station_PurifierFan") {
      offset = new THREE.Vector3(2.35, 0.65, 1.25);
    } else if (objectName === "Station_AlertLED" || objectName === "Station_Buzzer") {
      offset = new THREE.Vector3(1.6, 1.35, 1.9);
    } else if (objectName === "Station_LCD1602" || objectName === "Station_Button") {
      offset = new THREE.Vector3(-0.15, 0.45, 2.35);
    }
    this.cameraAnim = {
      fromPos: this.camera.position.clone(),
      toPos: center.clone().add(offset),
      fromTarget: this.controls.target.clone(),
      toTarget: center,
      progress: 0
    };
  }

  highlightObject(objectName) {
    this.selectedObjectName = objectName || null;
    if (this.sceneType === "glb") {
      this.#applyGlbBindings();
      return;
    }
    this.#applyHighlightScales();
  }

  updateState(partial = {}) {
    Object.assign(this.state, partial);
    if (partial.aqi === undefined && (partial.pm25 !== undefined || partial.co2 !== undefined)) {
      this.state.aqi = computeAqi(this.state.pm25, this.state.co2).score;
    }
    if (Array.isArray(partial.lcdLines) && partial.lcdLines.length >= 2) {
      this.#renderLcdCanvas(partial.lcdLines);
    }
    if (partial.buttonPressed) {
      this.buttonPressT = 0.45;
    }
  }

  syncDeviceBindings({ devices = [], bindings = [], animationBindings = [] } = {}) {
    this.objectBindings = bindings;
    this.animationBindings = animationBindings;
    this.deviceStatesById.clear();

    const byType = {};
    for (const dev of devices) {
      this.deviceStatesById.set(dev.id, dev);
      byType[dev.deviceType] = dev;
    }

    const pm25 = Number(byType.DUST_PM25?.attributes?.value ?? this.state.pm25);
    const co2 = Number(byType.CO2_SENSOR?.attributes?.value ?? this.state.co2);
    const temp = Number(byType.TEMP_HUMIDITY?.attributes?.temp ?? this.state.temp);
    const humidity = Number(byType.TEMP_HUMIDITY?.attributes?.humidity ?? this.state.humidity);
    const lcd = byType.LCD_1602;
    const fan = byType.FAN;
    const led = byType.LED;
    const buzzer = byType.BUZZER;
    const btn = byType.BUTTON;

    let doMask = 0;
    let diMask = 0;
    for (const dev of devices) {
      const mappingVals = Object.values(dev.attributeMapping || {});
      const isActive = Boolean(dev.attributes?.status);
      if (!isActive) continue;
      for (const portLabel of mappingVals) {
        const doMatch = /^DO(\d+)$/.exec(String(portLabel));
        if (doMatch) {
          const idx = Number(doMatch[1]) - 1;
          if (idx >= 0 && idx < 8) doMask |= 1 << idx;
        }
        const diMatch = /^DI(\d+)$/.exec(String(portLabel));
        if (diMatch) {
          const idx = Number(diMatch[1]) - 1;
          if (idx >= 0 && idx < 8) diMask |= 1 << idx;
        }
      }
    }
    if (doMask === 0) {
      if (fan?.attributes?.status) doMask |= 1 << 0;
      if (led?.attributes?.status) doMask |= 1 << 1;
      if (buzzer?.attributes?.status) doMask |= 1 << 2;
    }
    if (diMask === 0 && btn?.attributes?.status) {
      diMask |= 1 << 0;
    }

    this.updateState({
      pm25,
      co2,
      temp,
      humidity,
      aqi: computeAqi(pm25, co2).score,
      fanOn: Boolean(fan?.attributes?.status),
      ledOn: Boolean(led?.attributes?.status),
      buzzerOn: Boolean(buzzer?.attributes?.status),
      buttonPressed: Boolean(btn?.attributes?.status),
      doMask,
      diMask,
      lcdLines: lcd?.attributes?.line1
        ? [lcd.attributes.line1, lcd.attributes.line2 ?? ""]
        : this.state.lcdLines
    });

    this.#applyGlbBindings();
  }

  async loadGlb(url) {
    if (!this.webglReady) {
      return { objectNames: [], clipNames: [] };
    }
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(url);

    this.clearGlb();
    this.sceneType = "glb";
    if (this.proceduralGroup) {
      this.proceduralGroup.visible = false;
    }

    const root = gltf.scene;
    const box = new THREE.Box3().setFromObject(root);
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);
    const scale = 3.2 / maxDim;
    root.scale.setScalar(scale);

    box.setFromObject(root);
    const center = box.getCenter(new THREE.Vector3());
    root.position.set(-center.x, -box.min.y, -center.z);

    const objectNames = [];
    this.glbMaterials.clear();

    root.traverse((obj) => {
      if (obj.name) objectNames.push(obj.name);
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj.material) {
          obj.material = obj.material.clone();
          if (obj.name) {
            this.glbMaterials.set(obj.name, obj.material);
          }
        }
      }
    });

    this.glbGroup = root;
    this.scene.add(root);

    this.mixer = new THREE.AnimationMixer(root);
    this.clipActions.clear();
    const clipNames = [];
    for (const clip of gltf.animations || []) {
      clipNames.push(clip.name);
      this.clipActions.set(clip.name, this.mixer.clipAction(clip));
    }

    this.#applyGlbBindings();
    this.setPreset("overview");
    return { objectNames: [...new Set(objectNames)], clipNames };
  }

  clearGlb() {
    this.sceneType = "procedural";
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }
    this.clipActions.clear();
    this.glbMaterials.clear();
    if (this.glbGroup) {
      this.scene.remove(this.glbGroup);
      disposeObjectTree(this.glbGroup);
      this.glbGroup = null;
    }
    if (this.proceduralGroup) {
      this.proceduralGroup.visible = true;
    }
  }

  #applyGlbBindings() {
    if (this.sceneType !== "glb" || !this.glbGroup) return;

    // Reset emissive
    for (const [name, mat] of this.glbMaterials.entries()) {
      if (mat.emissive) {
        mat.emissive.setHex(name === this.selectedObjectName ? 0x0284c7 : 0x000000);
        mat.emissiveIntensity = name === this.selectedObjectName ? 0.55 : 0;
      }
    }

    // Highlight meshes bound to ON devices
    for (const b of this.objectBindings) {
      const dev = this.deviceStatesById.get(b.deviceId);
      const isOn = Boolean(dev?.attributes?.status);
      const mat = this.glbMaterials.get(b.objectName);
      if (mat?.emissive && isOn) {
        mat.emissive.setHex(0x10b981);
        mat.emissiveIntensity = 0.65;
      }
    }

    // Drive GLTF AnimationMixer clips
    for (const ab of this.animationBindings) {
      const action = this.clipActions.get(ab.clipName);
      const dev = this.deviceStatesById.get(ab.deviceId);
      if (!action || !dev) continue;

      const isOn = Boolean(dev.attributes?.status);
      const prev = this.prevDeviceActive.get(ab.deviceId);

      if (ab.trigger === "WHILE_ON") {
        if (isOn && !action.isRunning()) {
          action.setLoop(THREE.LoopRepeat, Infinity);
          action.reset().play();
        } else if (!isOn && action.isRunning()) {
          action.stop();
        }
      } else if (ab.trigger === "ON_TURN_ON" && prev === false && isOn) {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
        action.reset().play();
      } else if (ab.trigger === "ON_TURN_OFF" && prev === true && !isOn) {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
        action.reset().play();
      }

      this.prevDeviceActive.set(ab.deviceId, isOn);
    }
  }

  #animate = () => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.#animate);

    const dt = Math.min(0.05, this.clock.getDelta());
    const elapsed = this.clock.elapsedTime;

    if (this.cameraAnim) {
      this.cameraAnim.progress = Math.min(1, this.cameraAnim.progress + dt * 2.8);
      const t = 1 - Math.pow(1 - this.cameraAnim.progress, 3);
      this.camera.position.lerpVectors(this.cameraAnim.fromPos, this.cameraAnim.toPos, t);
      this.controls.target.lerpVectors(this.cameraAnim.fromTarget, this.cameraAnim.toTarget, t);
      if (this.cameraAnim.progress >= 1) this.cameraAnim = null;
    }

    this.controls.update();

    if (this.sceneType === "glb" && this.mixer) {
      this.mixer.update(dt);
    }

    if (this.proceduralGroup?.visible) {
      this.#updateProceduralFrame(dt, elapsed);
    }

    this.renderer.render(this.scene, this.camera);
  };

  #updateProceduralFrame(dt, elapsed) {
    const s = this.state;

    // 1. Fan rotation (DO1) with smooth acceleration & coast-down easing
    const targetSpeed = s.fanOn ? 18.0 : 0.0;
    const accelRate = s.fanOn ? 4.5 : 2.6;
    this.fanVelocity += (targetSpeed - this.fanVelocity) * Math.min(1, dt * accelRate);
    if (!s.fanOn && this.fanVelocity < 0.05) {
      this.fanVelocity = 0;
    }
    this.fanAngle += dt * this.fanVelocity;
    const fanRatio = Math.min(1, this.fanVelocity / 18.0);
    if (this.fanRotor) {
      this.fanRotor.rotation.x = this.fanAngle;
    }
    for (let i = 0; i < (this.airflowRings?.length || 0); i++) {
      const ring = this.airflowRings[i];
      if (fanRatio > 0.08) {
        const phase = (elapsed * 2.2 + i * 0.33) % 1;
        ring.position.x = 0.85 + phase * 0.85;
        ring.material.opacity = (1 - phase) * 0.65 * fanRatio;
      } else {
        ring.material.opacity = 0;
      }
    }

    // 2. AQI Warning Beacon LED (DO2)
    const aqiMeta = aqiBadgeMeta(s.aqi);
    if (this.beaconMat && this.beaconLight) {
      this.beaconMat.color.set(aqiMeta.color);
      this.beaconMat.emissive.set(aqiMeta.color);
      if (s.ledOn) {
        const pulse = 0.65 + 0.55 * Math.sin(elapsed * 7.5);
        this.beaconMat.emissiveIntensity = 1.2 * pulse;
        this.beaconLight.color.set(aqiMeta.color);
        this.beaconLight.intensity = 2.4 * pulse;
      } else {
        this.beaconMat.emissiveIntensity = 0.18;
        this.beaconLight.intensity = 0;
      }
    }

    // 3. Buzzer Sound-Wave Rings (DO3)
    if (this.buzzerMat) {
      this.buzzerMat.emissiveIntensity = s.buzzerOn ? 0.6 + 0.4 * Math.sin(elapsed * 18) : 0;
    }
    for (let i = 0; i < (this.soundRings?.length || 0); i++) {
      const wave = this.soundRings[i];
      if (s.buzzerOn) {
        const phase = (elapsed * 3.0 + i * 0.33) % 1;
        const scale = 0.7 + phase * 2.4;
        wave.scale.set(scale, scale, 1);
        wave.position.y = 2.16 + phase * 0.35;
        wave.material.opacity = (1 - phase) * 0.85;
      } else {
        wave.material.opacity = 0;
      }
    }

    // 4. Tactile Button Depression (DI1)
    if (this.buttonCap) {
      if (this.buttonPressT > 0) {
        this.buttonPressT = Math.max(0, this.buttonPressT - dt);
        this.buttonCap.position.z = 0.705;
      } else {
        this.buttonCap.position.z = s.buttonPressed ? 0.705 : 0.725;
      }
    }

    // 5. PM2.5 Haze & CO2 Plume particles (high-contrast sizing & palette across Light & Dark themes)
    const isDark = this.themeMode === "dark";
    if (this.dustPoints && this.dustMaterial) {
      const pmNorm = Math.min(1, Math.max(0, s.pm25 / 220));
      this.dustMaterial.opacity = 0.34 + pmNorm * 0.62;
      this.dustMaterial.size = 0.08 + pmNorm * 0.14;
      if (s.pm25 > 150) {
        this.dustMaterial.color.set(isDark ? "#f97316" : "#dc2626");
      } else if (s.pm25 > 100) {
        this.dustMaterial.color.set(isDark ? "#facc15" : "#d97706");
      } else {
        this.dustMaterial.color.set(isDark ? "#38bdf8" : "#0284c7");
      }

      const posAttr = this.dustPoints.geometry.getAttribute("position");
      const speedMult = s.fanOn ? 2.4 : 0.7;
      for (let i = 0; i < posAttr.count; i++) {
        let x = posAttr.getX(i) + this.dustVelocities[i * 3] * dt * speedMult;
        let y = posAttr.getY(i) + this.dustVelocities[i * 3 + 1] * dt;
        let z = posAttr.getZ(i) + this.dustVelocities[i * 3 + 2] * dt * speedMult;
        if (x > 2.8) x = -2.8;
        if (x < -2.8) x = 2.8;
        if (y > 3.1) y = 0.25;
        if (y < 0.25) y = 3.1;
        if (z > 2.1) z = -2.1;
        if (z < -2.1) z = 2.1;
        posAttr.setXYZ(i, x, y, z);
      }
      posAttr.needsUpdate = true;
    }

    if (this.co2Points && this.co2Material) {
      const co2Norm = Math.min(1, Math.max(0, (s.co2 - 400) / 1600));
      this.co2Material.opacity = 0.28 + co2Norm * 0.64;
      this.co2Material.size = 0.11 + co2Norm * 0.13;
      if (s.co2 > 1500) {
        this.co2Material.color.set(isDark ? "#f87171" : "#b91c1c");
      } else if (s.co2 > 1000) {
        this.co2Material.color.set(isDark ? "#fbbf24" : "#b45309");
      } else {
        this.co2Material.color.set(isDark ? "#94a3b8" : "#475569");
      }

      const posAttr = this.co2Points.geometry.getAttribute("position");
      for (let i = 0; i < posAttr.count; i++) {
        let y = posAttr.getY(i) + dt * (0.45 + co2Norm * 0.7);
        if (y > 2.75) {
          y = 1.3;
          posAttr.setX(i, -1.38 + (Math.random() - 0.5) * 0.14);
          posAttr.setZ(i, -0.25 + (Math.random() - 0.5) * 0.14);
        } else {
          posAttr.setY(i, y);
        }
      }
      posAttr.needsUpdate = true;
    }

    // 6. ESP32 Board DI / DO / AI LEDs
    for (let i = 0; i < 8; i++) {
      if (this.diLeds[i]) {
        const active = Boolean(s.diMask & (1 << i)) || (i === 0 && s.buttonPressed);
        this.diLeds[i].emissiveIntensity = active ? 2.0 : 0.12;
      }
      if (this.doLeds[i]) {
        const active =
          Boolean(s.doMask & (1 << i)) ||
          (i === 0 && s.fanOn) ||
          (i === 1 && s.ledOn) ||
          (i === 2 && s.buzzerOn);
        this.doLeds[i].emissiveIntensity = active ? 2.0 : 0.12;
      }
    }
    for (let i = 0; i < 3; i++) {
      if (this.aiLeds[i]) {
        const v = Number(s.aiVolts?.[i] ?? 0.3);
        this.aiLeds[i].emissiveIntensity = 0.25 + Math.min(1.8, (v / 3.3) * 1.8);
      }
    }
  }

  dispose() {
    this.disposed = true;
    this.unsubTheme?.();
    this.unsubTheme = null;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.renderer?.domElement) {
      this.renderer.domElement.removeEventListener("pointerdown", this._onPointerDown);
      this.renderer.domElement.removeEventListener("pointermove", this._onPointerMove);
      this.renderer.domElement.removeEventListener("pointerup", this._onPointerUp);
    }
    if (this.controls) {
      this.controls.dispose();
    }
    if (this.scene) {
      disposeObjectTree(this.scene);
    }
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.domElement?.remove();
    }
  }
}
