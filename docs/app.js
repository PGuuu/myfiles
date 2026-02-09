import * as THREE from "https://unpkg.com/three@0.160.0/build/three.module.js";
import { OrbitControls } from "https://unpkg.com/three@0.160.0/examples/jsm/controls/OrbitControls.js";
import * as pdfjsLib from "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.0.379/build/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc =
  "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.0.379/build/pdf.worker.min.mjs";

const stage = document.getElementById("stage");
const dropHint = document.getElementById("dropHint");
const importButton = document.getElementById("importButton");
const exportButton = document.getElementById("exportButton");
const resetButton = document.getElementById("resetButton");
const fileInput = document.getElementById("fileInput");
const preview = document.getElementById("preview");
const previewCanvas = document.getElementById("previewCanvas");
const previewMeta = document.getElementById("previewMeta");
const closePreview = document.getElementById("closePreview");

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 200);
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

const meshes = new Map();

const dbPromise = openDatabase();

init();
loadFromStorage();

function init() {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  stage.appendChild(renderer.domElement);

  camera.position.set(0, 5, 10);

  const ambient = new THREE.AmbientLight(0xffffff, 0.7);
  scene.add(ambient);

  const directional = new THREE.DirectionalLight(0xffffff, 0.8);
  directional.position.set(5, 10, 5);
  scene.add(directional);

  const grid = new THREE.GridHelper(40, 40, 0x222839, 0x1a1f2e);
  scene.add(grid);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;

  stage.addEventListener("pointermove", updatePointerPosition);
  stage.addEventListener("click", handleSceneClick);

  window.addEventListener("resize", resize);
  resize();

  function animate() {
    controls.update();
    renderer.render(scene, camera);
    requestAnimationFrame(animate);
  }
  animate();
}

function resize() {
  const { width, height } = stage.getBoundingClientRect();
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
}

function updatePointerPosition(event) {
  const rect = stage.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
}

async function handleSceneClick() {
  raycaster.setFromCamera(pointer, camera);
  const intersects = raycaster.intersectObjects([...meshes.values()].map((item) => item.mesh));
  if (!intersects.length) return;
  const hit = intersects[0].object;
  const entry = [...meshes.values()].find((item) => item.mesh === hit);
  if (!entry) return;
  await openPreview(entry);
}

function showDropHint(show) {
  dropHint.classList.toggle("active", show);
}

["dragenter", "dragover"].forEach((eventName) => {
  window.addEventListener(eventName, (event) => {
    event.preventDefault();
    showDropHint(true);
  });
});

["dragleave", "drop"].forEach((eventName) => {
  window.addEventListener(eventName, (event) => {
    event.preventDefault();
    showDropHint(false);
  });
});

window.addEventListener("drop", async (event) => {
  const files = [...event.dataTransfer.files].filter((file) => file.type === "application/pdf");
  if (!files.length) return;
  await importFiles(files);
});

importButton.addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", async (event) => {
  const files = [...event.target.files].filter((file) => file.type === "application/pdf");
  await importFiles(files);
  fileInput.value = "";
});

exportButton.addEventListener("click", exportToFolder);
resetButton.addEventListener("click", clearWorld);
closePreview.addEventListener("click", () => (preview.hidden = true));
preview.addEventListener("click", (event) => {
  if (event.target === preview) {
    preview.hidden = true;
  }
});
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !preview.hidden) {
    preview.hidden = true;
  }
});

async function importFiles(files) {
  for (const file of files) {
    try {
      const arrayBuffer = await file.arrayBuffer();
      const id = crypto.randomUUID();
      const entry = {
        id,
        name: file.name,
        data: arrayBuffer,
        createdAt: Date.now(),
      };
      await saveEntry(entry);
      await spawnPdf(entry);
    } catch (error) {
      console.error("Failed to import PDF", error);
      alert(`Failed to import ${file.name}. Please try another file.`);
    }
  }
}

async function loadFromStorage() {
  const entries = await getAllEntries();
  for (const entry of entries) {
    await spawnPdf(entry);
  }
}

async function spawnPdf(entry) {
  const textureCanvas = await renderPdfPage(entry.data, 1, 1.3);
  const texture = new THREE.CanvasTexture(textureCanvas);
  texture.needsUpdate = true;

  const geometry = new THREE.BoxGeometry(1.2, 1.6, 0.3);
  const materials = [
    new THREE.MeshStandardMaterial({ color: 0x1b2236 }),
    new THREE.MeshStandardMaterial({ color: 0x1b2236 }),
    new THREE.MeshStandardMaterial({ color: 0x2a334d }),
    new THREE.MeshStandardMaterial({ color: 0x2a334d }),
    new THREE.MeshStandardMaterial({ map: texture }),
    new THREE.MeshStandardMaterial({ color: 0x151a29 }),
  ];
  const mesh = new THREE.Mesh(geometry, materials);
  mesh.position.set(randomRange(-6, 6), 0.8, randomRange(-6, 6));
  mesh.rotation.y = randomRange(-Math.PI / 3, Math.PI / 3);
  scene.add(mesh);

  meshes.set(entry.id, { ...entry, mesh });
}

function randomRange(min, max) {
  return Math.random() * (max - min) + min;
}

async function renderPdfPage(data, pageNumber, scale) {
  const pdf = await pdfjsLib.getDocument({ data }).promise;
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvasContext: context, viewport }).promise;
  return canvas;
}

async function openPreview(entry) {
  try {
    const canvas = await renderPdfPage(entry.data, 1, 2);
    previewCanvas.width = canvas.width;
    previewCanvas.height = canvas.height;
    const context = previewCanvas.getContext("2d");
    context.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
    context.drawImage(canvas, 0, 0);
    previewMeta.textContent = `${entry.name} • Stored offline`;
    preview.hidden = false;
  } catch (error) {
    console.error("Failed to render preview", error);
    alert("Preview failed to load. Please re-import the PDF.");
  }
}

async function exportToFolder() {
  if (!window.showDirectoryPicker) {
    alert("File System Access API is not available in this browser.");
    return;
  }
  const directoryHandle = await window.showDirectoryPicker();
  for (const entry of meshes.values()) {
    const fileHandle = await directoryHandle.getFileHandle(entry.name, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(entry.data);
    await writable.close();
  }
  alert("Exported all PDFs to your selected folder.");
}

async function clearWorld() {
  if (!confirm("Clear all PDFs from this world?")) return;
  for (const item of meshes.values()) {
    scene.remove(item.mesh);
  }
  meshes.clear();
  await clearEntries();
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("pdf-world", 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("pdfs")) {
        db.createObjectStore("pdfs", { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore(mode, callback) {
  const db = await dbPromise;
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("pdfs", mode);
    const store = transaction.objectStore("pdfs");
    const result = callback(store);
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error);
  });
}

function saveEntry(entry) {
  return withStore("readwrite", (store) => store.put(entry));
}

function getAllEntries() {
  return withStore("readonly", (store) => store.getAll());
}

function clearEntries() {
  return withStore("readwrite", (store) => store.clear());
}
