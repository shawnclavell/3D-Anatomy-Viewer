/* ==========================================================================
   Anatomy Viewer Engine
   One shell, any model — controlled entirely by a JSON config file.

   URL usage:
     index.html?model=skeleton
   loads:
     models/skeleton.config.json

   FEATURES
     * Camera preset buttons generated from config
     * Click-to-select any bone (highlight + name readout)
     * Searchable bone index built from the model's materials
     * Isolate / Ghost to study one structure in context
     * Typed landmark / origin / insertion annotations
     * Author Mode with live preview and JSON export
     * PNG download of the current camera view
     * Student Freeze & Mark Up mode with drawing, text, undo, and PNG export
     * Full-screen model stage with accessible enter/exit state

   HOW SELECTION WORKS (and its one limitation)
     <model-viewer> exposes materials, not individual meshes. Selection uses
     materialFromPoint(), so anything sharing a glTF material is selected as a
     unit. In the Z-Anatomy skeleton, mirrored .l bones share a material with their
     .r twin — so clicking the left femur highlights BOTH femurs. If you need
     true per-side isolation, each object needs its own material (a Blender
     step), and this code will pick that up automatically with no changes.
   ========================================================================== */

(function () {
  "use strict";

  /* ------------------------------------------------------------- Settings */

  // Colour applied to the selected bone.
  //
  // These are LINEAR colour values (0-1), matching the glTF spec — they are
  // NOT the same numbers as a hex/sRGB colour. The values below correspond to
  // roughly #C0392B, a deep crimson.
  //
  //   deeper / darker red ..... [0.32, 0.02, 0.01]
  //   brighter fire red ....... [0.70, 0.06, 0.03]
  //   surgical blue ........... [0.03, 0.15, 0.45]
  //   teaching green .......... [0.05, 0.35, 0.12]
  var HIGHLIGHT_COLOR = [0.45, 0.03, 0.02];

  // A little self-illumination so the selected bone stays readable even when
  // it falls into shadow. Keep this low or the colour washes out.
  var HIGHLIGHT_EMISSIVE = [0.10, 0.005, 0.0];

  // Blue selection separates muscle bellies from their natural red surface.
  // Text selection/readouts remain the non-colour indication of selection.
  var MUSCLE_HIGHLIGHT_COLOR = [0.025, 0.32, 0.80];
  var MUSCLE_HIGHLIGHT_EMISSIVE = [0.005, 0.045, 0.12];

  // Surface colours for Z-Anatomy's attachment-area meshes. These mirror the
  // origin/insertion colours already used by the annotation controls.
  var ORIGIN_COLOR = [0.72, 0.055, 0.055];
  var INSERTION_COLOR = [0.125, 0.40, 0.72];
  var ATTACHMENT_EMISSIVE = [0.018, 0.035, 0.035];

  // Alpha applied to non-selected bones in "Ghost Others" mode.
  var GHOST_ALPHA = 0.07;

  // How far the pointer may move (px) between down and up and still count as
  // a click rather than a camera drag.
  var CLICK_SLOP = 5;

  /* ------------------------------------------------------------- Elements */

  var app            = document.querySelector(".app");
  var stage          = document.querySelector(".stage");
  var viewer         = document.getElementById("viewer");
  var modelTitle     = document.getElementById("modelTitle");
  var modelPicker    = document.getElementById("modelPicker");
  var presetList     = document.getElementById("presetList");
  var hotspotList    = document.getElementById("hotspotList");
  var annotationFilters = document.getElementById("annotationFilters");
  var boneList       = document.getElementById("boneList");
  var boneSearch     = document.getElementById("boneSearch");
  var boneCount      = document.getElementById("boneCount");
  var searchStatus   = document.getElementById("searchStatus");
  setIndexState("loading", "Opening the structure index… You can type now.");
  var searchStates = new Map();
  var pendingSelection = null;
  var sceneReady = false;
  var selectionName  = document.getElementById("selectionName");
  var isolateBtn     = document.getElementById("isolateBtn");
  var ghostBtn       = document.getElementById("ghostBtn");
  var showAllBtn     = document.getElementById("showAllBtn");
  var attachmentViewBtn = document.getElementById("attachmentViewBtn");
  var resetBtn       = document.getElementById("resetBtn");
  var downloadViewBtn = document.getElementById("downloadViewBtn");
  var fullscreenBtn  = document.getElementById("fullscreenBtn");
  var fullscreenLabel = document.getElementById("fullscreenLabel");
  var fullscreenStatus = document.getElementById("fullscreenStatus");
  var fullscreenMarkupBtn = document.getElementById("fullscreenMarkupBtn");
  var markupModeBtn  = document.getElementById("markupModeBtn");
  var authorModeBtn  = document.getElementById("authorModeBtn");
  var authorBanner   = document.getElementById("authorBanner");
  var authorPanel    = document.getElementById("authorPanel");
  var authorSnippet  = document.getElementById("authorSnippet");
  var annotationType = document.getElementById("annotationType");
  var annotationLabel = document.getElementById("annotationLabel");
  var annotationMuscle = document.getElementById("annotationMuscle");
  var annotationDescription = document.getElementById("annotationDescription");
  var previewAnnotationBtn = document.getElementById("previewAnnotationBtn");
  var copySnippetBtn = document.getElementById("copySnippetBtn");
  var downloadAnnotationsBtn = document.getElementById("downloadAnnotationsBtn");
  var loadingOverlay = document.getElementById("loadingOverlay");
  var loadingText    = document.getElementById("loadingText");
  var stageHint      = document.getElementById("stageHint");
  var markupWorkspace = document.getElementById("markupWorkspace");
  var markupCanvas   = document.getElementById("markupCanvas");
  var markupPenBtn   = document.getElementById("markupPenBtn");
  var markupTextBtn  = document.getElementById("markupTextBtn");
  var markupColor    = document.getElementById("markupColor");
  var markupSize     = document.getElementById("markupSize");
  var markupText     = document.getElementById("markupText");
  var markupUndoBtn  = document.getElementById("markupUndoBtn");
  var markupClearBtn = document.getElementById("markupClearBtn");
  var downloadMarkupBtn = document.getElementById("downloadMarkupBtn");
  var resume3dBtn    = document.getElementById("resume3dBtn");
  var markupStatus   = document.getElementById("markupStatus");

  /* ---------------------------------------------------------------- State */

  var config         = null;
  var layerVisibility = {};
  var layerDepth = null;
  var depthControls = null;
  var depthBefore = null;
  var meshVisibility = null;
  var defaultOrbit   = null;
  var defaultTarget  = null;
  var defaultPresetButton = null;
  var authorModeOn   = false;
  var markupModeOn   = false;
  var markupTool     = "pen";
  var markupOperations = [];
  var currentStroke  = null;
  var isDrawingMarkup = false;
  var markupHadCameraControls = true;
  var markupHintWasHidden = false;
  var hotspotCounter = 0;
  var hotspotData    = [];
  var pendingPoint   = null;
  var pendingAnnotation = null;
  var annotationVisibility = {
    landmark: true,
    origin: true,
    insertion: true,
    note: true
  };

  // Snapshot of every material's original look, so we can always restore.
  // { name, material, baseColor:[r,g,b,a], emissive:[r,g,b], alphaMode }
  var materialStates = [];
  var selectedName   = null;
  var selectedNames = new Set();
  var viewMode       = "all";   // "all" | "isolate" | "ghost"
  var hiddenStructures = new Set();
  var hideHistory = [];

  // Do not export a poster/empty canvas or reset an unavailable specimen.
  resetBtn.disabled = true;
  downloadViewBtn.disabled = true;

  function visibilityChanged(message, selectionOnly) {
    updateAnnotationVisibility();
    filterStructureList();
    document.dispatchEvent(new CustomEvent("anatomy-visibility", { detail: { message: message || "", selectionOnly: !!selectionOnly } }));
  }
  function hideSelectedStructure() {
    hideStructureByName(selectedName);
  }
  function hideStructureByName(name) {
    if (!meshVisibility || !name || markupModeOn || !isStructureVisible(findState(name))) return;
    hiddenStructures.add(name);
    hideHistory.push(name);
    selectedNames.delete(name);
    refreshSelection();
    visibilityChanged("Hidden " + prettifyName(name) + ". " + hiddenStructures.size + " structures hidden.");
  }
  function restoreHiddenStructure(name) {
    if (markupModeOn || !hiddenStructures.delete(name)) return;
    hideHistory = hideHistory.filter(function (item) { return item !== name; });
    restoreView();
    visibilityChanged("Restored " + prettifyName(name) + ". Anatomy Layers switches still apply.");
  }
  window.AnatomyDissection = {
    state: function () { return {
      ready: !!meshVisibility && !markupModeOn,
      selected: selectedName ? { name: selectedName, label: prettifyName(selectedName) } : null,
      hidden: Array.from(hiddenStructures).map(function (name) { return { name: name, label: prettifyName(name) }; }),
      undoName: hideHistory[hideHistory.length - 1] || null
    }; },
    hideSelected: hideSelectedStructure,
    restore: restoreHiddenStructure,
    undo: function () { if (hideHistory.length && !markupModeOn) restoreHiddenStructure(hideHistory[hideHistory.length - 1]); },
    restoreAll: function () { if (!markupModeOn) showAll(); }
  };

  /* ------------------------------------------------------------- Bootstrap */

  function getModelParam() {
    return new URLSearchParams(window.location.search).get("model") || document.documentElement.dataset.defaultModel || "muscular";
  }

  function init() {
    var modelKey = getModelParam();
    modelPicker.value = modelKey;
    var respiratoryGuide = document.getElementById("respiratoryGuide");
    if (respiratoryGuide) respiratoryGuide.hidden = modelKey !== "respiratory" && modelKey !== "layered";
    var endocrineGuide = document.getElementById("endocrineGuide");
    if (endocrineGuide) endocrineGuide.hidden = modelKey !== "endocrine" && modelKey !== "layered";

    var configUrl = "models/" + modelKey + ".config.json";

    // Config files are tiny and frequently tuned during local authoring.
    // Avoid stale camera presets after a reload; the GLB itself remains
    // explicitly cache-busted through its config URL when needed.
    fetch(configUrl, { cache: "no-store" })
      .then(function (response) {
        if (!response.ok) {
          throw new Error("HTTP " + response.status);
        }
        return response.json();
      })
      .then(function (cfg) {
        config = cfg;
        applyConfig(cfg);
      })
      .catch(function () {
        showFatalError(
          'Could not load config for "' + modelKey + '".',
          "Expected a valid JSON file at: " + configUrl
        );
      });
  }

  var loadModelBtn = document.createElement("button");
  loadModelBtn.type = "button";
  loadModelBtn.className = "btn";
  loadModelBtn.id = "loadModelBtn";
  loadModelBtn.textContent = "Load model";
  modelPicker.parentElement.insertAdjacentElement("afterend", loadModelBtn);
  document.getElementById("modelPickerHelp").textContent = "Choose a model, then use Load model to open it.";
  loadModelBtn.addEventListener("click", function () {
    var url = new URL(window.location.href);
    url.searchParams.set("model", modelPicker.value);
    url.searchParams.delete("review");
    url.searchParams.delete("viewer");
    window.location.assign(url.toString());
  });

  function showFatalError(headline, detail) {
    pendingSelection = null;
    document.getElementById("modelProgress").hidden = true;
    document.getElementById("modelPercent").textContent = "";
    setIndexState("unavailable", "Structure search unavailable. Reload the page to try again.");
    resetBtn.disabled = true;
    downloadViewBtn.disabled = true;
    loadingOverlay.classList.remove("is-hidden");
    loadingOverlay.querySelector(".spinner").hidden = true;
    loadingText.textContent = headline + " Reload the page to try again.";
    modelTitle.textContent = "Error";
    var detailEl = document.createElement("div");
    detailEl.className = "loading__detail";
    detailEl.textContent = detail;
    loadingOverlay.appendChild(detailEl);
  }

  /* ---------------------------------------------------------- Apply config */

  function applyConfig(cfg) {
    if (window.AnatomyAccessibility) window.AnatomyAccessibility.configure(cfg);
    modelTitle.textContent = cfg.label || "Untitled Specimen";
    var hasMuscles = cfg.structureMembership && Object.keys(cfg.structureMembership).some(function (name) { return cfg.structureMembership[name] === "muscles"; });
    document.getElementById("muscleInformationCoverage").hidden = !hasMuscles;
    if (hasMuscles) {
      var options = document.getElementById("muscleInformationCoverage").closest("details");
      if (options) options.addEventListener("toggle", function () {
        if (options.open) loadMuscleInformation();
      });
      if (!options || options.open) loadMuscleInformation();
    }
    document.title = cfg.label ? cfg.label + " — Anatomy Viewer" : "Anatomy Viewer";

    viewer.setAttribute("alt", cfg.alt || (cfg.label || "Anatomy") + ": interactive 3D anatomy specimen. Select named structures using the structure index; use Text study & help for available descriptions.");
    if (cfg.structureGroups) {
      viewer.setAttribute("disable-tap", "");
      if (cfg.attachmentsByStructure) attachmentViewBtn.classList.remove("is-hidden");
      document.getElementById("structureIndexLabel").textContent = "Structure Index";
      boneSearch.placeholder = "Search structures…";
      boneSearch.setAttribute("aria-label", "Search anatomical structures");
      selectionName.textContent = "Choose a structure in the model or index";
      stageHint.textContent = "Click a structure to select it";
      document.getElementById("structureLayers").classList.remove("is-hidden");
      document.getElementById("modelReviewNote").textContent = cfg.reviewNote || "";
      cfg.structureGroups.forEach(function (group) {
        layerVisibility[group.id] = group.visible !== false;
        var button = document.createElement("button");
        button.type = "button";
        button.className = "annotation-filter annotation-filter--" + group.id;
        button.dataset.layer = group.id;
        button.textContent = group.label;
        if (group.description) button.title = group.description;
        button.setAttribute("aria-pressed", String(layerVisibility[group.id]));
        button.classList.toggle("is-active", layerVisibility[group.id]);
        button.addEventListener("click", function () {
          clearLayerDepth();
          layerVisibility[group.id] = !layerVisibility[group.id];
          syncLayerButton(button);
          applyLayerChange();
        });
        document.getElementById("layerButtons").appendChild(button);
      });
      if (cfg.layerStudyViews || cfg.structureGroups.some(function (group) { return group.id === "muscles"; })) {
        buildLayerDepth();
      }
    }

    viewer.addEventListener("load", onModelLoaded, { once: true });
    window.loadAnatomyModel(viewer, cfg, onModelError);
    // The config already names every material on grouped models. Keep these
    // lightweight search records separate from the live WebGL materials.
    var names = cfg.searchNames || Object.keys(cfg.structureMembership || {});
    if (names.length) {
      buildBoneList(names.map(function (name) { return {name:name}; }));
      setIndexState("ready", "");
      filterStructureList();
    }

    buildPresetList(cfg.cameraPresets || []);
    buildHotspots(cfg.hotspots || []);
  }

  function syncLayerButton(button) {
    var visible = layerVisibility[button.dataset.layer] !== false;
    button.setAttribute("aria-pressed", String(visible));
    button.classList.toggle("is-active", visible);
  }

  function applyLayerChange(message, restoreNormalView) {
    selectedNames.forEach(function (name) {
      if (!isStructureVisible(findState(name))) selectedNames.delete(name);
    });
    selectedName = Array.from(selectedNames).pop() || null;
    if (!selectedName) clearSelection();
    if (restoreNormalView) restoreView();
    else restoreAll();
    if (selectedName) selectByName(selectedName, { scrollIntoView: false, refresh: true });
    filterStructureList();
    visibilityChanged(message);
  }

  var depthStages = ["Skin", "Fascia and connective tissue", "Bursae", "Tendon sheaths", "Muscles", "Tendons", "Skeleton with origins and insertions", "Nerves with skeleton"];
  var depthGroups = [];
  var unifiedDepth = false;
  var skeletonDepth = 6;
  var nerveDepth = 7;
  var respiratoryDepth = -1;

  function depthOpacity(group, depth) {
    // On the combined model the eyes also fade with the outer skin.
    if (unifiedDepth && group === "senses" && depth < 1) return 1 - depth;
    var stage = depthGroups.findIndex(function (groups) { return groups.indexOf(group) !== -1; });
    if (group === "respiratory-pleura") return 0;
    if (group === "endocrine" || group === "respiratory" || group === "respiratory-lungs") {
      return stage === -1 ? 0 : Math.max(0, 1 - Math.abs(depth - stage));
    }
    if (stage !== -1 && stage !== skeletonDepth && stage !== nerveDepth) return Math.max(0, Math.min(1, stage + 1 - depth));
    if (unifiedDepth && (group === "skeleton" || isAttachmentGroup(group))) {
      var boneOpacity = Math.max(0, Math.min(1, skeletonDepth + 1 - depth));
      if (group === "skeleton") {
        var respiratoryFocus = respiratoryDepth < 0 ? 0 : Math.max(0, 1 - Math.abs(depth - respiratoryDepth));
        return boneOpacity * (1 - 0.72 * respiratoryFocus);
      }
      return boneOpacity * Math.max(0, Math.min(1, depth - skeletonDepth + 1));
    }
    if (isAttachmentGroup(group)) return Math.max(0, Math.min(1, depth - (skeletonDepth - 1)));
    if (stage !== -1 && stage === nerveDepth) return Math.max(0, Math.min(1, depth - (nerveDepth - 1)));
    return 1;
  }

  function clearLayerDepth() {
    layerDepth = null;
    depthBefore = null;
    updateLayerDepthControls();
  }

  function depthDescription(depth) {
    var stage = Math.floor(depth);
    return depth === stage ? depthStages[stage]
      : "Removing " + depthStages[stage] + "; approaching " + depthStages[stage + 1];
  }

  function updateLayerDepthControls() {
    if (!depthControls) return;
    var disabled = !materialStates.length || markupModeOn;
    depthControls.range.disabled = disabled;
    depthControls.select.disabled = disabled;
    depthControls.back.disabled = disabled || layerDepth === 0;
    depthControls.next.disabled = disabled || layerDepth === depthStages.length - 1;
    if (layerDepth !== null) {
      depthControls.range.value = String(Math.round(layerDepth * 100));
      depthControls.select.value = String(Math.floor(layerDepth));
    } else depthControls.select.value = "";
    var description = layerDepth === null ? "Custom layers. Move the slider to apply a depth stage." : depthDescription(layerDepth);
    depthControls.output.textContent = layerDepth === null ? "Custom" : depthStages[Math.floor(layerDepth)];
    depthControls.range.setAttribute("aria-valuetext", description);
  }

  function applyLayerDepth(value, frameStage) {
    if (!materialStates.length || markupModeOn) return;
    layerDepth = Math.max(0, Math.min(depthStages.length - 1, value));
    config.structureGroups.forEach(function (group) {
      layerVisibility[group.id] = depthOpacity(group.id, layerDepth) > 0;
    });
    document.querySelectorAll('#layerButtons [data-layer]').forEach(syncLayerButton);
    applyLayerChange("", true);
    if (frameStage && layerDepth === respiratoryDepth && config.respiratoryStageView) {
      var viewIndex = config.cameraPresets.findIndex(function (preset) {
        return preset.name === config.respiratoryStageView;
      });
      if (viewIndex >= 0) presetList.querySelectorAll(".preset-btn")[viewIndex].click();
    }
    updateLayerDepthControls();
  }

  function commitLayerDepth() {
    if (depthBefore && JSON.stringify(depthBefore) !== JSON.stringify(viewerSnapshot())) {
      viewerUndoStack.push({state:depthBefore,label:"layer depth"});
      if (viewerUndoStack.length > 40) viewerUndoStack.shift();
      updateUndoButtons();
    }
    depthBefore = null;
    if (layerDepth !== null) visibilityChanged("Layer depth: " + depthDescription(layerDepth) + ". Removed structures stay removed.");
  }

  function buildLayerDepth() {
    unifiedDepth = getModelParam() === "layered";
    var softTissues = unifiedDepth ? [
      ["Tendon sheaths and bursae", ["sheaths", "bursae"]],
      ["Muscles and tendons", ["muscles", "tendons"]],
      ["Endocrine system", ["endocrine"]],
      ["Respiratory system", ["respiratory", "respiratory-lungs"]]
    ] : [
      ["Bursae", ["bursae"]], ["Tendon sheaths", ["sheaths"]],
      ["Muscles", ["muscles"]], ["Endocrine system", ["endocrine"]], ["Tendons", ["tendons"]]
    ];
    var candidates = [
      ["Skin", ["skin", "head", "trunk", "upper", "lower"]],
      ["Fascia and connective tissue", ["fascia"]]
    ].concat(softTissues, [
      ["Skeleton with origins and insertions", ["skeleton"]],
      [unifiedDepth ? "Nervous system" : "Nerves with skeleton", ["central", "peripheral", "meninges", "senses", "eyes"]]
    ]).filter(function (stage) {
      return config.structureGroups.some(function (group) { return stage[1].indexOf(group.id) !== -1; });
    });
    depthStages = candidates.map(function (stage) { return stage[0]; });
    depthGroups = candidates.map(function (stage) { return stage[1]; });
    respiratoryDepth = depthGroups.findIndex(function (groups) { return groups.indexOf("respiratory") !== -1; });
    skeletonDepth = depthGroups.findIndex(function (groups) { return groups.indexOf("skeleton") !== -1; });
    nerveDepth = depthGroups.findIndex(function (groups) { return groups.indexOf("central") !== -1; });
    var field = document.createElement("fieldset");
    field.className = "layer-depth";
    var help = "Slide to fade skin, fascia and connective tissue, bursae, tendon sheaths, muscles, and tendons. Available stages appear in the Go to stage menu. The skeleton shows linked origins in red and insertions in blue; placement review is pending. Unmatched surfaces stay hidden. Arrow keys adjust depth. Individual switches customize the layers. Removed structures stay removed.";
    field.innerHTML = '<legend title="' + help + '">Layer depth</legend>' +
      '<p id="layerDepthHelp" class="visually-hidden">' + help + '</p>' +
      '<label for="layerDepth" class="visually-hidden">Surface to deeper anatomy</label>' +
      '<output id="layerDepthStatus" for="layerDepth"></output>' +
      '<input id="layerDepth" title="' + help + '" type="range" min="0" max="700" step="1" value="0" aria-describedby="layerDepthHelp">' +
      '<div class="layer-depth-steps"><button type="button" id="layerDepthBack">Shallower</button><button type="button" id="layerDepthNext">Deeper</button></div>' +
      '<label for="layerDepthStage" class="visually-hidden">Go to stage</label><select id="layerDepthStage"><option value="" disabled>Go to stage</option></select>';
    (document.getElementById("customLayerControls") || document.getElementById("layerButtons")).before(field);
    depthControls = {
      range:field.querySelector("input"), output:field.querySelector("output"),
      select:field.querySelector("select"), back:field.querySelector("#layerDepthBack"), next:field.querySelector("#layerDepthNext")
    };
    depthControls.range.max = String((depthStages.length - 1) * 100);
    depthStages.forEach(function (label, index) {
      var option = document.createElement("option");
      option.value = String(index); option.textContent = label; depthControls.select.appendChild(option);
    });
    depthControls.range.addEventListener("input", function () {
      if (!depthBefore) depthBefore = viewerSnapshot();
      applyLayerDepth(Number(depthControls.range.value) / 100);
    });
    depthControls.range.addEventListener("change", commitLayerDepth);
    depthControls.select.addEventListener("change", function () {
      depthBefore = viewerSnapshot();
      applyLayerDepth(Number(depthControls.select.value), true);
      commitLayerDepth();
    });
    depthControls.back.addEventListener("click", function () {
      applyLayerDepth(layerDepth === null ? 0 : Math.max(0, Math.ceil(layerDepth) - 1), true);
      if (layerDepth !== null) visibilityChanged("Layer depth: " + depthDescription(layerDepth) + ".");
    });
    depthControls.next.addEventListener("click", function () {
      applyLayerDepth(layerDepth === null ? 0 : Math.min(depthStages.length - 1, Math.floor(layerDepth) + 1), true);
      if (layerDepth !== null) visibilityChanged("Layer depth: " + depthDescription(layerDepth) + ".");
    });
    document.addEventListener("anatomy-visibility", updateLayerDepthControls);
    document.addEventListener("anatomy-markup", updateLayerDepthControls);
    viewer.addEventListener("load", updateLayerDepthControls);
    updateLayerDepthControls();
  }

  function onModelLoaded() {
    resetBtn.disabled = false;
    downloadViewBtn.disabled = false;
    var configuredDefault = applyConfiguredDefaultPreset();

    defaultOrbit = configuredDefault
      ? configuredDefault.orbit
      : (viewer.getCameraOrbit ? viewer.getCameraOrbit().toString() : viewer.cameraOrbit);
    defaultTarget = configuredDefault && configuredDefault.target
      ? configuredDefault.target
      : (viewer.getCameraTarget ? viewer.getCameraTarget().toString() : viewer.cameraTarget);

    snapshotMaterials();
    if (window.AnatomyMeshVisibility) {
      meshVisibility = window.AnatomyMeshVisibility.bind(viewer, materialStates);
      if (!meshVisibility) {
        document.getElementById("modelReviewNote").textContent += " Surface selection adapter unavailable; use the structure index.";
      }
    }
    sceneReady = true;
    // Reuse the same buttons to preserve focus when the model arrives.
    if (!searchStates.size || searchStates.size !== materialStates.length ||
        materialStates.some(function (state) { return !searchStates.has(state.name); })) {
      buildBoneList(materialStates);
    } else {
      materialStates.forEach(function (state) { searchStates.set(state.name, state); });
    }
    if (boneList.querySelector("button")) {
      setIndexState("ready", "");
    } else {
      setIndexState("unavailable", "This model has no searchable structures.");
    }
    restoreAll();
    if (respiratoryDepth >= 0 && new URLSearchParams(window.location.search).get("stage") === "respiratory") {
      applyLayerDepth(respiratoryDepth, true);
    }
    filterStructureList();

    markupModeBtn.disabled = false;
    fullscreenMarkupBtn.disabled = false;
    loadingOverlay.classList.add("is-hidden");
    if (window.AnatomyAccessibility) window.AnatomyAccessibility.loaded();
    visibilityChanged();
    if (pendingSelection) {
      var pending = pendingSelection;
      pendingSelection = null;
      var target = findState(pending.name);
      if (target && isIndexedStructure(target)) {
        selectIndexedStructure(target, pending.additive);
        // The platform link can fire while the camera picker is still disabled.
        var query = new URLSearchParams(location.search);
        if (query.get("structure") === pending.name && query.has("view")) {
          var index = (config.cameraPresets || []).findIndex(function (preset) {
            return preset.name === query.get("view");
          });
          if (index >= 0) presetList.querySelectorAll(".preset-btn")[index].click();
        }
      } else searchStatus.textContent = "That structure is unavailable on this model.";
    }
  }

  function onModelError() {
    showFatalError("The 3D file failed to load.", config ? config.glb : "");
  }

  /* ---------------------------------------------------------- Camera views */

  function applyCamera(orbit, target) {
    if (orbit) {
      viewer.setAttribute("camera-orbit", orbit);
      viewer.cameraOrbit = orbit;
    }
    if (target) {
      viewer.setAttribute("camera-target", target);
      viewer.cameraTarget = target;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches && viewer.jumpCameraToGoal) viewer.jumpCameraToGoal();
  }

  function applyConfiguredDefaultPreset() {
    var presets = config && config.cameraPresets;
    var index = config && config.defaultPreset;

    if (!Array.isArray(presets) || !Number.isInteger(index) || !presets[index]) {
      return null;
    }

    var preset = presets[index];
    applyCamera(preset.orbit, preset.target);

    defaultPresetButton = presetList.querySelectorAll(".preset-btn")[index] || null;
    setActivePreset(defaultPresetButton);
    return preset;
  }

  function buildPresetList(presets) {
    presetList.innerHTML = "";

    if (!presets.length) {
      presetList.innerHTML = '<li class="empty-note">No preset views defined yet.</li>';
      return;
    }

    presets.forEach(function (preset, index) {
      var li = document.createElement("li");
      var btn = document.createElement("button");
      btn.className = "preset-btn";
      btn.type = "button";
      btn.setAttribute("aria-pressed", "false");

      var num = document.createElement("span");
      num.className = "preset-btn__index";
      num.textContent = String(index + 1).padStart(2, "0");

      var label = document.createElement("span");
      label.textContent = preset.name;

      btn.appendChild(num);
      btn.appendChild(label);

      btn.addEventListener("click", function () {
        applyCamera(preset.orbit, preset.target);
        setActivePreset(btn);
      });

      li.appendChild(btn);
      presetList.appendChild(li);
    });
  }

  function setActivePreset(activeBtn) {
    Array.prototype.forEach.call(
      presetList.querySelectorAll(".preset-btn"),
      function (b) { b.classList.remove("is-active"); b.setAttribute("aria-pressed", "false"); }
    );
    if (activeBtn) {
      activeBtn.classList.add("is-active");
      activeBtn.setAttribute("aria-pressed", "true");
    }
    document.dispatchEvent(new CustomEvent("anatomy-viewchange", { detail: {
      index: activeBtn ? Array.prototype.indexOf.call(presetList.querySelectorAll(".preset-btn"), activeBtn) : -1
    } }));
  }

  /* --------------------------------------------------------- Full screen */

  function getFullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function isStageFullscreen() {
    return getFullscreenElement() === stage;
  }

  function updateFullscreenUi() {
    var active = isStageFullscreen();
    fullscreenBtn.classList.toggle("is-active", active);
    fullscreenBtn.setAttribute("aria-pressed", active ? "true" : "false");
    fullscreenBtn.setAttribute("aria-label", active ? "Exit full screen model view" : "Full screen model view");
    fullscreenLabel.textContent = active ? "Exit full screen" : "Full screen";
    fullscreenStatus.textContent = active
      ? "Full screen model view opened. Press Escape or use Exit full screen to return."
      : "Full screen model view closed.";

    if (markupModeOn) {
      window.setTimeout(resizeMarkupCanvas, 0);
    }
  }

  function requestStageFullscreen() {
    if (stage.requestFullscreen) return stage.requestFullscreen();
    if (stage.webkitRequestFullscreen) return stage.webkitRequestFullscreen();
    return null;
  }

  function exitStageFullscreen() {
    if (document.exitFullscreen) return document.exitFullscreen();
    if (document.webkitExitFullscreen) return document.webkitExitFullscreen();
    return null;
  }

  function handleFullscreenError() {
    fullscreenStatus.textContent = "Full screen is unavailable here. Open the viewer in a new tab and try again.";
    fullscreenLabel.textContent = "Full screen unavailable";
    window.setTimeout(updateFullscreenUi, 1800);
  }

  fullscreenBtn.hidden = !(stage.requestFullscreen || stage.webkitRequestFullscreen);
  fullscreenBtn.addEventListener("click", function () {
    try {
      var result = isStageFullscreen() ? exitStageFullscreen() : requestStageFullscreen();
      if (result && typeof result.catch === "function") result.catch(handleFullscreenError);
    } catch (error) {
      handleFullscreenError();
    }
  });

  document.addEventListener("fullscreenchange", updateFullscreenUi);
  document.addEventListener("webkitfullscreenchange", updateFullscreenUi);

  resetBtn.addEventListener("click", function () {
    applyCamera(defaultOrbit, defaultTarget);
    setActivePreset(defaultPresetButton);
  });

  downloadViewBtn.addEventListener("click", function () {
    var original = downloadViewBtn.textContent;
    downloadViewBtn.disabled = true;
    downloadViewBtn.textContent = "Rendering PNG…";

    captureViewerBlob()
      .then(function (blob) {
        downloadBlob(blob, slugify(config && config.label || "anatomy-model") + "-view.png");
        downloadViewBtn.textContent = "Downloaded (" + formatFileSize(blob.size) + ")";
      })
      .catch(function () {
        downloadViewBtn.textContent = "Download failed";
      })
      .then(function () {
        window.setTimeout(function () {
          downloadViewBtn.disabled = false;
          downloadViewBtn.textContent = original;
        }, 1400);
      });
  });

  function captureViewerBlob() {
    if (typeof viewer.toBlob === "function") {
      return viewer.toBlob({ mimeType: "image/png", idealAspect: false });
    }

    // Older model-viewer builds expose either toDataURL() or only the
    // internal display canvas. Keep both fallbacks so image export remains
    // available without forcing every deployed course page to upgrade at once.
    if (typeof viewer.toDataURL === "function") {
      return fetch(viewer.toDataURL("image/png")).then(function (response) {
        return response.blob();
      });
    }

    var canvas = viewer.shadowRoot && viewer.shadowRoot.querySelector("canvas");
    if (canvas && typeof canvas.toBlob === "function") {
      return new Promise(function (resolve, reject) {
        canvas.toBlob(function (blob) {
          if (blob) resolve(blob);
          else reject(new Error("Canvas capture returned no image."));
        }, "image/png");
      });
    }

    if (canvas && typeof canvas.toDataURL === "function") {
      return fetch(canvas.toDataURL("image/png")).then(function (response) {
        return response.blob();
      });
    }

    return Promise.reject(new Error("Image capture is unavailable in this browser."));
  }

  /* ------------------------------------------------------ Student markup */

  markupModeBtn.addEventListener("click", function () {
    if (markupModeOn) exitMarkupMode();
    else enterMarkupMode();
  });

  fullscreenMarkupBtn.addEventListener("click", enterMarkupMode);

  resume3dBtn.addEventListener("click", exitMarkupMode);

  function enterMarkupMode() {
    setAuthorMode(false);
    markupModeOn = true;
    markupOperations = [];
    currentStroke = null;
    isDrawingMarkup = false;
    markupHadCameraControls = viewer.hasAttribute("camera-controls");
    markupHintWasHidden = stageHint.classList.contains("is-hidden");

    if (markupHadCameraControls) viewer.removeAttribute("camera-controls");
    viewer.blur();
    setFrozenStudyControls(true);

    app.classList.add("is-markup");
    stage.classList.add("is-markup");
    stageHint.classList.add("is-hidden");
    markupWorkspace.hidden = false;
    markupModeBtn.classList.add("btn--active");
    markupModeBtn.setAttribute("aria-pressed", "true");
    markupModeBtn.textContent = "Resume 3D";

    setMarkupTool("pen");
    resizeMarkupCanvas();
    updateMarkupControls();
    setMarkupStatus("View frozen. Pen ready — draw directly on the anatomy view.");
    document.dispatchEvent(new CustomEvent("anatomy-markup", { detail: { active: true } }));
  }

  function exitMarkupMode() {
    if (!markupModeOn) return;

    markupModeOn = false;
    isDrawingMarkup = false;
    currentStroke = null;
    markupOperations = [];

    if (markupHadCameraControls) viewer.setAttribute("camera-controls", "");
    setFrozenStudyControls(false);

    app.classList.remove("is-markup");
    stage.classList.remove("is-markup");
    if (!markupHintWasHidden) stageHint.classList.remove("is-hidden");
    markupWorkspace.hidden = true;
    markupModeBtn.classList.remove("btn--active");
    markupModeBtn.setAttribute("aria-pressed", "false");
    markupModeBtn.textContent = "Freeze & Mark Up";
    updateMarkupControls();
    document.dispatchEvent(new CustomEvent("anatomy-markup", { detail: { active: false } }));
  }

  var frozenControlStates = [];

  function setFrozenStudyControls(frozen) {
    Array.prototype.forEach.call(
      document.querySelectorAll(".sidebar__section"),
      function (section) {
        if (frozen) section.setAttribute("inert", "");
        else section.removeAttribute("inert");
      }
    );

    var controls = [resetBtn, downloadViewBtn, authorModeBtn];
    if (frozen) {
      frozenControlStates = controls.map(function (control) {
        return { control: control, disabled: control.disabled };
      });
      controls.forEach(function (control) { control.disabled = true; });
    } else {
      frozenControlStates.forEach(function (item) {
        item.control.disabled = item.disabled;
      });
      frozenControlStates = [];
    }
  }

  function setMarkupTool(tool) {
    markupTool = tool;
    var penActive = tool === "pen";
    markupPenBtn.classList.toggle("is-active", penActive);
    markupPenBtn.setAttribute("aria-pressed", penActive ? "true" : "false");
    markupTextBtn.classList.toggle("is-active", !penActive);
    markupTextBtn.setAttribute("aria-pressed", penActive ? "false" : "true");
    markupWorkspace.classList.toggle("is-text-mode", !penActive);

    if (penActive) {
      setMarkupStatus("Pen ready. Draw directly on the frozen view.");
    } else {
      setMarkupStatus("Text ready. Type a label, then click where it belongs.");
      markupText.focus();
    }
  }

  markupPenBtn.addEventListener("click", function () { setMarkupTool("pen"); });
  markupTextBtn.addEventListener("click", function () { setMarkupTool("text"); });

  function resizeMarkupCanvas() {
    if (!markupModeOn) return;
    var rect = markupCanvas.getBoundingClientRect();
    var ratio = window.devicePixelRatio || 1;
    var width = Math.max(1, Math.round(rect.width * ratio));
    var height = Math.max(1, Math.round(rect.height * ratio));

    if (markupCanvas.width !== width || markupCanvas.height !== height) {
      markupCanvas.width = width;
      markupCanvas.height = height;
    }
    renderMarkup();
  }

  function getMarkupPoint(event) {
    var rect = markupCanvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height))
    };
  }

  markupCanvas.addEventListener("pointerdown", function (event) {
    if (!markupModeOn || event.button !== 0) return;
    event.preventDefault();

    if (markupTool === "text") {
      placeMarkupText(getMarkupPoint(event));
      return;
    }

    isDrawingMarkup = true;
    currentStroke = {
      type: "stroke",
      color: markupColor.value,
      size: Number(markupSize.value),
      points: [getMarkupPoint(event)]
    };
    markupCanvas.setPointerCapture(event.pointerId);
    renderMarkup();
  });

  markupCanvas.addEventListener("pointermove", function (event) {
    if (!isDrawingMarkup || !currentStroke) return;
    event.preventDefault();
    currentStroke.points.push(getMarkupPoint(event));
    renderMarkup();
  });

  function finishMarkupStroke(event) {
    if (!isDrawingMarkup || !currentStroke) return;
    event.preventDefault();
    isDrawingMarkup = false;
    markupOperations.push(currentStroke);
    currentStroke = null;
    renderMarkup();
    updateMarkupControls();
    setMarkupStatus("Stroke added. Undo, add text, or download the marked view.");
  }

  markupCanvas.addEventListener("pointerup", finishMarkupStroke);
  markupCanvas.addEventListener("pointercancel", finishMarkupStroke);

  function placeMarkupText(point) {
    var text = markupText.value.trim();
    if (!text) {
      setMarkupStatus("Type text in the toolbar first, then click the view to place it.");
      markupText.focus();
      return;
    }

    markupOperations.push({
      type: "text",
      color: markupColor.value,
      size: Number(markupSize.value),
      text: text,
      point: point
    });
    renderMarkup();
    updateMarkupControls();
    setMarkupStatus('Placed “' + text + '”. Click again to repeat it, or type a new label.');
  }

  document.getElementById("placeMarkupTextBtn").addEventListener("click", function () {
    var x = document.getElementById("markupX");
    var y = document.getElementById("markupY");
    if (!x.reportValidity() || !y.reportValidity()) return;
    if (!x.value || !y.value) { setMarkupStatus("Enter both position percentages."); return; }
    placeMarkupText({ x: Number(x.value) / 100, y: Number(y.value) / 100 });
  });

  function renderMarkup() {
    var labelList = document.getElementById("markupLabelList");
    labelList.textContent = "";
    markupOperations.filter(function (op) { return op.type === "text"; }).forEach(function (op) {
      var item = document.createElement("li");
      item.textContent = op.text + " — horizontal " + Math.round(op.point.x * 100) + "%, vertical " + Math.round(op.point.y * 100) + "%";
      labelList.appendChild(item);
    });
    var context = markupCanvas.getContext("2d");
    var ratio = window.devicePixelRatio || 1;
    var cssWidth = markupCanvas.width / ratio;
    var cssHeight = markupCanvas.height / ratio;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, markupCanvas.width, markupCanvas.height);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);

    markupOperations.forEach(function (operation) {
      drawMarkupOperation(context, operation, cssWidth, cssHeight);
    });
    if (currentStroke) drawMarkupOperation(context, currentStroke, cssWidth, cssHeight);
  }

  function drawMarkupOperation(context, operation, width, height) {
    context.save();
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = operation.color;
    context.fillStyle = operation.color;

    if (operation.type === "stroke") {
      context.lineWidth = operation.size;
      context.beginPath();
      operation.points.forEach(function (point, index) {
        var x = point.x * width;
        var y = point.y * height;
        if (index === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      });
      if (operation.points.length === 1) {
        var onlyPoint = operation.points[0];
        context.arc(onlyPoint.x * width, onlyPoint.y * height, operation.size / 2, 0, Math.PI * 2);
        context.fill();
      } else {
        context.stroke();
      }
    } else if (operation.type === "text") {
      var fontSize = 15 + operation.size * 1.8;
      var x = operation.point.x * width;
      var y = operation.point.y * height;
      context.font = "600 " + fontSize + "px system-ui, sans-serif";
      context.textBaseline = "top";
      context.lineWidth = Math.max(3, fontSize / 6);
      context.strokeStyle = "rgba(8, 10, 12, 0.88)";
      context.strokeText(operation.text, x, y, Math.max(40, width - x - 8));
      context.fillText(operation.text, x, y, Math.max(40, width - x - 8));
    }
    context.restore();
  }

  markupUndoBtn.addEventListener("click", function () {
    if (!markupOperations.length) return;
    markupOperations.pop();
    renderMarkup();
    updateMarkupControls();
    setMarkupStatus(markupOperations.length ? "Last mark removed." : "Canvas is clear.");
  });

  markupClearBtn.addEventListener("click", function () {
    markupOperations = [];
    currentStroke = null;
    renderMarkup();
    updateMarkupControls();
    setMarkupStatus("Canvas cleared. Pen ready.");
  });

  function updateMarkupControls() {
    var empty = markupOperations.length === 0;
    markupUndoBtn.disabled = empty;
    markupClearBtn.disabled = empty;
  }

  function setMarkupStatus(message) {
    markupStatus.textContent = message;
  }

  downloadMarkupBtn.addEventListener("click", function () {
    var original = downloadMarkupBtn.textContent;
    downloadMarkupBtn.disabled = true;
    downloadMarkupBtn.textContent = "Rendering…";
    setMarkupStatus("Preparing the marked-up PNG…");

    captureViewerBlob()
      .then(loadBlobImage)
      .then(function (image) {
        var output = document.createElement("canvas");
        output.width = markupCanvas.width;
        output.height = markupCanvas.height;
        var context = output.getContext("2d");
        context.fillStyle = "#111417";
        context.fillRect(0, 0, output.width, output.height);
        context.drawImage(image, 0, 0, output.width, output.height);
        context.drawImage(markupCanvas, 0, 0, output.width, output.height);

        return new Promise(function (resolve, reject) {
          output.toBlob(function (blob) {
            if (blob) resolve(blob);
            else reject(new Error("Markup export returned no image."));
          }, "image/png");
        });
      })
      .then(function (blob) {
        var filename = slugify(config && config.label || "anatomy-model") + "-marked-view.png";
        downloadBlob(blob, filename);
        downloadMarkupBtn.textContent = "Downloaded (" + formatFileSize(blob.size) + ")";
        setMarkupStatus("Marked view downloaded. Resume 3D when you are finished.");
      })
      .catch(function () {
        downloadMarkupBtn.textContent = "Download failed";
        setMarkupStatus("The browser could not export this view. Your on-screen marks are still here.");
      })
      .then(function () {
        window.setTimeout(function () {
          downloadMarkupBtn.disabled = false;
          downloadMarkupBtn.textContent = original;
        }, 1600);
      });
  });

  function loadBlobImage(blob) {
    return new Promise(function (resolve, reject) {
      var image = new Image();
      var url = URL.createObjectURL(blob);
      image.onload = function () {
        URL.revokeObjectURL(url);
        resolve(image);
      };
      image.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error("Could not read captured viewer image."));
      };
      image.src = url;
    });
  }

  window.addEventListener("resize", function () {
    if (markupModeOn) resizeMarkupCanvas();
  });

  document.addEventListener("keydown", function (event) {
    if (markupModeOn && event.key === "Escape" && !document.querySelector("dialog[open]")) exitMarkupMode();
  });

  /* ====================================================================
     MATERIALS — selection, highlighting, isolation
     ==================================================================== */

  function snapshotMaterials() {
    materialStates = [];

    if (!viewer.model || !viewer.model.materials) {
      return;
    }

    viewer.model.materials.forEach(function (mat) {
      var pbr = mat.pbrMetallicRoughness;
      var base = pbr && pbr.baseColorFactor
        ? Array.prototype.slice.call(pbr.baseColorFactor)
        : [1, 1, 1, 1];

      var emissive = mat.emissiveFactor
        ? Array.prototype.slice.call(mat.emissiveFactor)
        : [0, 0, 0];

      var alphaMode = "OPAQUE";
      try {
        if (mat.getAlphaMode) alphaMode = mat.getAlphaMode();
        else if (mat.alphaMode) alphaMode = mat.alphaMode;
      } catch (e) { /* keep default */ }

      materialStates.push({
        name: mat.name || "(unnamed material)",
        material: mat,
        baseColor: base,
        emissive: emissive,
        alphaMode: alphaMode
      });
    });
  }

  function prettifyName(raw) {
    raw = config && config.structureLabels && config.structureLabels[raw] || raw;
    return raw
      .replace(/\.\d{3}$/, "")            // strip Blender's .001 suffix
      .replace(/_/g, " ")
      .replace(/\.r$/i, " (right)")
      .replace(/\.l$/i, " (left)")
      .trim();
  }

  function setEmissive(state, rgb) {
    try {
      state.material.setEmissiveFactor(rgb);
    } catch (e) { /* material may not support it */ }
  }

  /**
   * Apply a look to one material.
   *   rgb   - [r,g,b] linear colour, or null to keep the material's own colour
   *   alpha - 0..1 opacity
   */
  function applyLook(state, rgb, alpha) {
    var pbr = state.material.pbrMetallicRoughness;
    if (!pbr) return;

    var c = rgb || state.baseColor;

    try {
      if (alpha < 1) {
        state.material.setAlphaMode("BLEND");
      } else {
        state.material.setAlphaMode(state.alphaMode);
      }
      pbr.setBaseColorFactor([c[0], c[1], c[2], alpha]);
      if (meshVisibility) meshVisibility.apply(state, alpha > 0);
    } catch (e) { /* ignore */ }
  }

  function highlight(state) {
    // Retain the ivory tendon region while highlighting its parent muscle.
    var owner = materialOwner(state.name);
    var muscle = config && config.structureMembership && config.structureMembership[owner] === "muscles";
    var linked = owner !== state.name;
    applyLook(state, linked ? null : (muscle ? MUSCLE_HIGHLIGHT_COLOR : HIGHLIGHT_COLOR), 1);
    setEmissive(state, linked && muscle ? state.emissive : (muscle ? MUSCLE_HIGHLIGHT_EMISSIVE : HIGHLIGHT_EMISSIVE));
  }

  function materialOwner(name) {
    return config && config.materialOwners && config.materialOwners[name] || name;
  }

  function highlightStructure(name) {
    materialStates.forEach(function (state) {
      if (materialOwner(state.name) === name) highlight(state);
    });
  }

  function layerOpacity(state) {
    var groups = config && config.structureGroups || [];
    var id = structureGroupId(state);
    var group = groups.find(function (item) { return item.id === id; });
    var opacity = group && typeof group.opacity === "number" ? group.opacity : 1;
    return opacity * (layerDepth === null ? 1 : depthOpacity(id, layerDepth));
  }

  function restoreMaterial(state) {
    var groupId = structureGroupId(state);
    if (isAttachmentGroup(groupId) && isStructureVisible(state)) {
      setEmissive(state, ATTACHMENT_EMISSIVE);
      applyLook(state, groupId === "origin" ? ORIGIN_COLOR : INSERTION_COLOR, layerOpacity(state));
      return;
    }
    setEmissive(state, state.emissive);
    applyLook(state, null, isStructureVisible(state) ? layerOpacity(state) * (state.baseColor.length > 3 ? state.baseColor[3] : 1) : 0);
  }

  function structureGroupId(state) {
    if (!state || !config || !config.structureMembership) return null;
    var shared = config.sharedLayerMembership && config.sharedLayerMembership[state.name];
    if (shared && layerVisibility[shared] === true) return shared;
    return config.structureMembership[state.name] || null;
  }

  function isAttachmentGroup(groupId) {
    return groupId === "origin" || groupId === "insertion";
  }

  function selectedAttachments(groupId) {
    if (!selectedName || !config || !config.attachmentsByStructure) return [];
    var patches = new Set();
    selectedNames.forEach(function (name) {
      var record = config.attachmentsByStructure[name];
      if (record && Array.isArray(record[groupId])) record[groupId].forEach(function (patch) { patches.add(patch); });
    });
    return Array.from(patches);
  }

  function isStructureVisible(state) {
    if (state && hiddenStructures.has(materialOwner(state.name))) return false;
    if (!state || !config || !config.structureMembership) return true;
    var groupId = structureGroupId(state);
    if (isAttachmentGroup(groupId)) {
      var linked = layerDepth !== null && layerDepth > skeletonDepth - 1
        ? config.attachmentOwners && config.attachmentOwners[state.name] && config.attachmentOwners[state.name].length
        : selectedAttachments(groupId).indexOf(state.name) !== -1;
      return layerVisibility[groupId] !== false && !!linked;
    }
    return layerVisibility[groupId] !== false;
  }

  function isIndexedStructure(state) {
    if (materialOwner(state.name) !== state.name) return false;
    var groupId = structureGroupId(state);
    if (!groupId || !config || !Array.isArray(config.structureGroups)) return true;
    for (var i = 0; i < config.structureGroups.length; i++) {
      if (config.structureGroups[i].id === groupId) {
        return config.structureGroups[i].index !== false;
      }
    }
    return true;
  }

  function restoreAll() {
    materialStates.forEach(restoreMaterial);
  }

  var muscleDetailsData = null;
  var muscleDetailsError = false;
  var muscleDetailsLoading = false;

  function hasMuscleInformation(name) {
    var entry = muscleDetailsData && muscleDetailsData[name];
    return !!entry && ["origin", "insertion", "action", "innervation"].every(function (key) {
      return typeof entry[key] === "string" && entry[key].trim() && !/pending review/i.test(entry[key]);
    }) && Array.isArray(entry.sources) && entry.sources.length > 0;
  }

  function loadMuscleInformation() {
    if (muscleDetailsData || muscleDetailsError || muscleDetailsLoading) return;
    muscleDetailsLoading = true;
    fetch("models/muscular.details.json?v=20261022").then(function (response) {
      if (!response.ok) throw new Error("Muscle details unavailable");
      return response.json();
    }).then(function (data) {
      muscleDetailsData = data.entries || {};
      muscleDetailsLoading = false;
      var membership = config.structureMembership || {};
      var names = Object.keys(membership).filter(function (name) { return membership[name] === "muscles" && !(config.materialOwners && config.materialOwners[name]); });
      var count = names.filter(hasMuscleInformation).length;
      document.getElementById("muscleCoverageStatus").textContent = count + " of " + names.length +
        " muscle meshes have origin, insertion, action and innervation text. Remaining entries are incomplete. Sourced text and colored attachment surfaces have separate review status.";
      document.getElementById("muscleInformationOnly").disabled = false;
      updateMuscleDetails(selectedName);
      filterStructureList();
    }).catch(function () {
      muscleDetailsError = true;
      muscleDetailsLoading = false;
      document.getElementById("muscleCoverageStatus").textContent = "Muscle information could not be loaded. Reload to retry; the 3D model remains available.";
      updateMuscleDetails(selectedName);
    });
  }

  var referenceInformation = null;
  var referenceLoading = false;
  var referenceInformationFailed = false;

  function referenceKey(label) {
    return label.replace(/^[^:]+::/, "").replace(/\s+\((left|right|source side unspecified)\)$/i, "").trim().toLowerCase();
  }

  function loadReferenceInformation() {
    if (referenceInformation || referenceInformationFailed || referenceLoading) return;
    referenceLoading = true;
    fetch("models/structure.details.json?v=20261209-study18").then(function (response) {
      if (!response.ok) throw new Error("Reference descriptions unavailable");
      return response.json();
    }).then(function (data) {
      referenceInformation = {};
      data.entries.forEach(function (entry) {
        entry.aliases.forEach(function (alias) { referenceInformation[referenceKey(alias)] = entry; });
      });
      updateMuscleDetails(selectedName);
    }).catch(function () {
      referenceInformationFailed = true;
      updateMuscleDetails(selectedName);
    }).finally(function () { referenceLoading = false; });
  }

  function updateMuscleDetails(name) {
    var panel = document.getElementById("muscleDetails");
    var fields = document.getElementById("muscleDetailsFields");
    var note = document.getElementById("muscleDetailsNote");
    var sources = document.getElementById("muscleDetailsSources");
    var muscle = config && config.structureMembership && config.structureMembership[name] === "muscles";
    var referencePreview = document.documentElement.dataset.referenceCards === "review";
    panel.hidden = !name || !config || (!muscle && !referencePreview);
    fields.textContent = "";
    sources.textContent = "";
    var closeUpButton = document.getElementById("endocrineCloseUp");
    if (closeUpButton) closeUpButton.hidden = true;
    if (panel.hidden) return;
    if (muscle) loadMuscleInformation();
    else if (referencePreview) loadReferenceInformation();
    var entry = muscle ? muscleDetailsData && muscleDetailsData[name]
      : referenceInformation && referenceInformation[referenceKey(prettifyName(name))];
    if (closeUpButton) {
      closeUpButton.hidden = !(entry && entry.closeUp);
      closeUpButton.onclick = closeUpButton.hidden ? null : function () {
        applyIsolate(true);
        applyCamera(entry.closeUp.orbit, entry.closeUp.target);
        visibilityChanged("Close-up of " + prettifyName(name) + ". Nearby structures are faded.");
      };
    }
    var informationFields = muscle ? [["Name", prettifyName(name)], ["Origin", entry && entry.origin],
     ["Insertion", entry && entry.insertion], ["Action", entry && entry.action],
     ["Innervation", entry && entry.innervation]] : entry ? [["Name", prettifyName(name)],
      ["Type", entry.type], ["Location", entry.location], ["Connections / nearby", entry.relations], ["Overview", entry.description]]
      : [["Name", prettifyName(name)]];
    panel.querySelector("h3").textContent = muscle ? "Muscle information" : "Structure information";
    informationFields.forEach(function (field) {
      var term = document.createElement("dt");
      term.textContent = field[0];
      var definition = document.createElement("dd");
      definition.textContent = field[1] || (muscleDetailsLoading ? "Loading…" : "Details pending review.");
      fields.appendChild(term);
      fields.appendChild(definition);
    });
    note.textContent = muscleDetailsError ? "Information could not be loaded. Reload to retry." :
      entry ? entry.status + " Text descriptions do not certify the colored surface placements." :
      "This muscle's information has not yet been added. Attachment surface counts are shown separately.";
    if (!muscle) note.textContent = entry ? entry.status : referenceInformationFailed
      ? "Reference descriptions could not be loaded. Reload to retry."
      : referenceInformation ? "A reference description has not yet been authored for this structure."
      : "Loading reference descriptions…";
    (entry && entry.sources || []).forEach(function (source) {
      if (!/^https:\/\//.test(source.url)) return;
      var item = document.createElement("li");
      var link = document.createElement("a");
      link.href = source.url;
      link.textContent = source.title;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      item.appendChild(link);
      sources.appendChild(item);
    });
  }

  /* -------------------------------------------------------- Selection API */

/* Platform multi-structure selection, 2026-12-08. */
  var keepSelections = false;
  var selectionPanels = [];
  function refreshSelection() {
    selectedName = Array.from(selectedNames).pop() || null;
    if (selectedName) selectByName(selectedName, { scrollIntoView: false, refresh: true });
    else { clearSelection(); visibilityChanged("Selection cleared.", true); }
  }
  function buildSelectionPanel(parent, id) {
    if (!parent) return;
    var panel = document.createElement("section");
    panel.setAttribute("aria-label", "Multiple structure selection");
    panel.hidden = true;
    var help = document.createElement("p");
    help.id = id + "Help"; help.className = "empty-note";
    help.textContent = "Select one structure, or enable Keep multiple selections to add or deselect structures with each click. You can also hold Ctrl while clicking, or use Ctrl+Enter or Ctrl+Space on a named result or Select structure button. Isolate and Ghost Others apply to the group; details and Remove apply to the active structure. Clear selection does not restore removed anatomy.";
    var clear = document.createElement("button");
    clear.type = "button"; clear.className = "btn"; clear.textContent = "Clear selection";
    var list = document.createElement("ul");
    list.setAttribute("aria-label", "Selected structures");
    var toggleLabel = document.createElement("label");
    toggleLabel.className = "multi-selection-toggle";
    var toggle = document.createElement("input");
    toggle.type = "checkbox";
    toggle.setAttribute("aria-describedby", help.id);
    toggleLabel.append(toggle, document.createTextNode("Keep multiple selections"));
    panel.append(toggleLabel, help, clear, list);
    toggle.addEventListener("change", function () {
      keepSelections = toggle.checked;
      selectionPanels.forEach(function (ui) { ui.toggle.checked = keepSelections; });
    });
    // Keep group controls ahead of the potentially long Text Study result list.
    var tips = parent.querySelector("#screenReaderTipsTitle");
    if (tips) parent.insertBefore(panel, tips.closest("section"));
    else parent.appendChild(panel);
    selectionPanels.push({panel:panel,clear:clear,list:list,toggle:toggle});
    clear.addEventListener("click", function () {
      clearSelection(); visibilityChanged("Selection cleared.", true);
      document.getElementById(panel.closest('dialog') ? 'studySearch' : 'boneSearch').focus();
    });
  }
  function renderSelectionPanels() {

    selectionPanels.forEach(function (ui) {
      ui.panel.hidden = !config;
      ui.toggle.checked = keepSelections;
      ui.toggle.disabled = markupModeOn || !materialStates.length;
      ui.clear.disabled = !selectedNames.size || markupModeOn;
      ui.list.replaceChildren();
      selectedNames.forEach(function (name) {
        var li = document.createElement("li");
        var remove = document.createElement("button");
        remove.type = "button"; remove.className = "btn"; remove.style.minHeight = "44px";
        remove.textContent = "Deselect: " + prettifyName(name) + (name === selectedName ? " (active)" : "");
        remove.disabled = markupModeOn;
        remove.addEventListener("click", function () {
          selectedNames.delete(name); refreshSelection();
          (selectedNames.size ? ui.clear : document.getElementById(ui.panel.closest('dialog') ? 'studySearch' : 'boneSearch')).focus();
        });
        li.appendChild(remove); ui.list.appendChild(li);
      });
    });
  }
  buildSelectionPanel(selectionName.parentElement, "sidebarMultiMuscle");
  buildSelectionPanel(document.querySelector("dialog"), "studyMultiMuscle");
  document.addEventListener("anatomy-visibility", renderSelectionPanels);
  document.addEventListener("anatomy-markup", renderSelectionPanels);

  function selectByName(name, options) {
    options = options || {};
    if (markupModeOn) return;
    name = materialOwner(name);

    // Attachment patches are intentionally not separate study-list entries.
    // If a visible patch receives the click, keep the related muscle selected.
    if (config && config.attachmentOwners && config.attachmentOwners[name]) {
      var patchOwners = config.attachmentOwners[name];
      name = patchOwners.indexOf(selectedName) !== -1 ? selectedName : patchOwners[0];
    }

    var selectable = findState(name);
    if (!selectable || !isStructureVisible(selectable)) return;
    if (!options.refresh) {
      if (options.additive || keepSelections) {
        if (selectedNames.has(name)) {
          selectedNames.delete(name);
          refreshSelection();
          return;
        }
      } else selectedNames.clear();
      selectedNames.add(name);
    }
    selectedName = name;

    // Reset every material, then re-apply the current view mode.
    restoreAll();

    var state = findState(name);

    if (!state || !isStructureVisible(state)) {
      clearSelection();
      return;
    }

    selectedNames.forEach(highlightStructure);

    updateMuscleDetails(name);
    selectionName.textContent = selectedNames.size > 1
      ? selectedNames.size + " structures selected. Active: " + prettifyName(state.name)
      : prettifyName(state.name);
    selectionName.classList.remove("selection__name--empty");

    var attachmentStatus = document.getElementById("attachmentStatus");
    var group = config && config.structureMembership && config.structureMembership[name];
    attachmentStatus.hidden = ["muscles", "tendons", "fascia"].indexOf(group) === -1;
    if (!attachmentStatus.hidden) {
      var attachments = config.attachmentsByStructure && config.attachmentsByStructure[name];
      var origins = attachments ? attachments.origin.length : 0;
      var insertions = attachments ? attachments.insertion.length : 0;
      var sharedSurface = attachments && attachments.origin.concat(attachments.insertion).some(function (patch) {
        return config.attachmentOwners && config.attachmentOwners[patch] && config.attachmentOwners[patch].length > 1;
      });
      attachmentStatus.textContent = origins || insertions
        ? "Source surfaces: " + origins + " origin, " + insertions + " insertion. " +
          (sharedSurface ? "Includes shared group surfaces. " : "") + "Placement review pending."
        : "No attachment surfaces linked in this build. Review pending.";
    }

    isolateBtn.disabled = false;
    ghostBtn.disabled = false;
    attachmentViewBtn.disabled = !config || !config.attachmentsByStructure || !config.attachmentsByStructure[name];
    showAllBtn.disabled = false;

    markBoneListActive(name);

    // Re-apply isolate/ghost around the NEW selection if one was active.
    if (viewMode === "isolate") applyIsolate(false);
    else if (viewMode === "ghost") applyIsolate(true);
    else if (viewMode === "attachments") applyAttachmentView();
    else if (viewMode === "endpoint") {
      if (endpointPatches(attachmentEndpoint).length) showAttachmentEndpoint(attachmentEndpoint, false);
      else restoreView();
    }

    if (options.scrollIntoView !== false) {
      var el = boneList.querySelector('[data-mat="' + cssEscape(name) + '"]');
      if (el && el.scrollIntoView) {
        el.scrollIntoView({ block: "nearest" });
      }
    }

    hideStageHint();
    visibilityChanged("", true);
  }

  function findState(name) {
    for (var i = 0; i < materialStates.length; i++) {
      if (materialStates[i].name === name) return materialStates[i];
    }
    return null;
  }

  function clearSelection() {
    selectedNames.clear();
    selectedName = null;
    updateMuscleDetails(null);
    viewMode = "all";
    isolateBtn.classList.remove("btn--active");
    ghostBtn.classList.remove("btn--active");
    attachmentViewBtn.classList.remove("btn--active");
    attachmentViewBtn.setAttribute("aria-pressed", "false");
    restoreAll();
    selectionName.textContent = config && config.structureGroups ? "Choose a structure in the model or index" : "Click a bone in the model";
    selectionName.classList.add("selection__name--empty");
    document.getElementById("attachmentStatus").hidden = true;
    document.getElementById("attachmentStatus").textContent = "";
    isolateBtn.disabled = true;
    ghostBtn.disabled = true;
    attachmentViewBtn.disabled = true;
    markBoneListActive(null);
  }

  function boneContextOpacity(state, baseOpacity) {
    var boost = structureGroupId(state) === "skeleton" ? config.boneContextOpacityBoost || 0 : 0;
    return Math.min(1, Math.max(0, baseOpacity + boost));
  }

  function applyIsolate(ghost) {
    if (!selectedName) return;

    materialStates.forEach(function (state) {
      if (selectedNames.has(materialOwner(state.name)) && isStructureVisible(state)) {
        highlight(state);
      } else if (isAttachmentGroup(structureGroupId(state)) && isStructureVisible(state)) {
        restoreMaterial(state);
      } else {
        applyLook(state, null, ghost && isStructureVisible(state) ? boneContextOpacity(state, GHOST_ALPHA) : 0);
      }
    });

    viewMode = ghost ? "ghost" : "isolate";
    attachmentViewBtn.classList.remove("btn--active");
    attachmentViewBtn.setAttribute("aria-pressed", "false");
    isolateBtn.classList.toggle("btn--active", viewMode === "isolate");
    ghostBtn.classList.toggle("btn--active", viewMode === "ghost");
    showAllBtn.disabled = false;
  }

  function showAll() {
    hiddenStructures.clear();
    hideHistory = [];
    restoreView();
    visibilityChanged("All manually hidden structures restored. Anatomy Layers switches still apply.");
  }

  function restoreView() {
    viewMode = "all";
    restoreAll();

    if (selectedName) {
      var state = findState(selectedName);
      if (state) selectedNames.forEach(highlightStructure);
    }

    isolateBtn.classList.remove("btn--active");
    ghostBtn.classList.remove("btn--active");
    attachmentViewBtn.classList.remove("btn--active");
    attachmentViewBtn.setAttribute("aria-pressed", "false");
  }

  var attachmentEndpoint = null;
  var endpointControls = document.createElement("div");
  endpointControls.id = "attachmentEndpointControls";
  var endpointNote = document.createElement("p");
  endpointNote.className = "empty-note";
  endpointNote.id = "attachmentEndpointNote";
  endpointNote.setAttribute("role", "status");
  var endpointButtons = [];
  ["origin", "insertion"].forEach(function (kind) {
    var button = document.createElement("button");
    button.type = "button"; button.className = "btn";
    button.textContent = kind === "origin" ? "Origin" : "Insertion";
    button.id = "attachment" + (kind === "origin" ? "Origin" : "Insertion") + "Btn";
    button.setAttribute("aria-describedby", endpointNote.id);
    button.style.minHeight = "44px";
    button.disabled = true;
    button.addEventListener("click", function () { showAttachmentEndpoint(kind, true); });
    endpointControls.appendChild(button); endpointButtons.push(button);
  });
  endpointControls.appendChild(endpointNote);
  attachmentViewBtn.insertAdjacentElement("afterend", endpointControls);
  function endpointPatches(kind) {
    var record = selectedName && config && config.attachmentsByStructure && config.attachmentsByStructure[selectedName];
    return (record && record[kind] || []).filter(function (name) {
      return findState(name) && !hiddenStructures.has(materialOwner(name));
    });
  }
  function syncEndpointControls() {
    endpointControls.hidden = !config || !config.attachmentsByStructure || !selectedName;
    endpointButtons.forEach(function (button, i) {
      var kind = i ? "insertion" : "origin";
      button.disabled = markupModeOn || !meshVisibility || !endpointPatches(kind).length;
      button.setAttribute("aria-label", (kind === "origin" ? "Origin" : "Insertion") + " close-up" + (selectedName ? " for " + prettifyName(selectedName) : ""));
      button.setAttribute("aria-pressed", String(viewMode === "endpoint" && attachmentEndpoint === kind));
    });
    if (viewMode !== "endpoint") endpointNote.textContent = "Close-up source surfaces; skeleton faded. Placement review pending. Removed surfaces stay removed.";
  }
  document.addEventListener("anatomy-visibility", syncEndpointControls);
  document.addEventListener("anatomy-markup", syncEndpointControls);
  function showAttachmentEndpoint(kind, frame) {
    if (markupModeOn) return;
    var names = endpointPatches(kind);
    var states = names.map(findState);
    var bounds = meshVisibility && meshVisibility.bounds(states);
    if (!bounds) return;
    attachmentEndpoint = kind; viewMode = "endpoint";
    materialStates.forEach(function (state) {
      if (names.indexOf(state.name) !== -1) applyLook(state, null, 1);
      else applyLook(state, null, structureGroupId(state) === "skeleton" && isStructureVisible(state) ? boneContextOpacity(state, 0.14) : 0);
    });
    if (frame) {
      var orbit = viewer.getCameraOrbit(), rect = viewer.getBoundingClientRect();
      var fov = viewer.getFieldOfView() * Math.PI / 180;
      var radius = Math.max(0.10, bounds.size.length() * 0.85 /
        (Math.tan(fov / 2) * Math.min(1, rect.width / rect.height)));
      applyCamera(orbit.theta + "rad " + orbit.phi + "rad " + radius + "m",
        bounds.center.x + "m " + bounds.center.y + "m " + bounds.center.z + "m");
      setActivePreset(null);
    }
    var owners = new Set();
    names.forEach(function (name) { (config.attachmentOwners[name] || []).forEach(function (owner) { owners.add(prettifyName(owner)); }); });
    endpointNote.textContent = prettifyName(selectedName) + ": " + kind + ". " + names.length +
      " source surface(s). " + (owners.size > 1 ? "Shared surface owners: " + Array.from(owners).join("; ") + ". " : "") +
      "Placement review pending. Go back restores the previous view.";
    isolateBtn.classList.remove("btn--active"); ghostBtn.classList.remove("btn--active");
    attachmentViewBtn.classList.remove("btn--active"); attachmentViewBtn.setAttribute("aria-pressed", "false");
    syncEndpointControls();
    if (frame) visibilityChanged(endpointNote.textContent, true);
  }
  function applyAttachmentView() {
    if (!selectedName) return;
    materialStates.forEach(function (state) {
      var group = structureGroupId(state);
      if ((group === "skeleton" || isAttachmentGroup(group)) && isStructureVisible(state)) {
        restoreMaterial(state);
      } else {
        applyLook(state, null, 0);
      }
    });
    viewMode = "attachments";
    attachmentViewBtn.classList.add("btn--active");
    attachmentViewBtn.setAttribute("aria-pressed", "true");
    isolateBtn.classList.remove("btn--active");
    ghostBtn.classList.remove("btn--active");
  }
  attachmentViewBtn.addEventListener("click", function () {
    if (viewMode === "attachments") restoreView();
    else applyAttachmentView();
  });

  isolateBtn.addEventListener("click", function () {
    if (viewMode === "isolate") restoreView();
    else applyIsolate(false);
  });

  ghostBtn.addEventListener("click", function () {
    if (viewMode === "ghost") restoreView();
    else applyIsolate(true);
  });

  showAllBtn.addEventListener("click", showAll);

  /* ------------------------------------------------------------ Bone index */

  function structureSearchTerms(value) {
    return value.toLowerCase()
      .replace(/\bknee\s*cap\b/g, "patella")
      .replace(/\bcollar\s*bone\b/g, "clavicle")
      .match(/[a-z0-9]+/g) || [];
  }

  function matchesStructureQuery(label, query) {
    var words = structureSearchTerms(label);
    return structureSearchTerms(query).every(function (term) {
      return words.some(function (word) { return word.indexOf(term) === 0; });
    });
  }
  window.matchesAnatomyStructureQuery = matchesStructureQuery;

  function rankStructureQuery(label, query) {
    var terms = structureSearchTerms(query);
    var words = structureSearchTerms(label);
    return terms.filter(function (term) { return words.indexOf(term) === -1; }).length * 100 +
      words.filter(function (word) { return word !== "left" && word !== "right"; }).length;
  }
  window.rankAnatomyStructureQuery = rankStructureQuery;

  function selectIndexedStructure(state, additive) {
    additive = additive || keepSelections;
    if (markupModeOn || hiddenStructures.has(state.name)) return;
    if (!sceneReady) {
      pendingSelection = {name:state.name, additive:additive};
      searchStatus.textContent = prettifyName(state.name) + " will open when the model is ready. Edit the search to cancel.";
      return;
    }
    var group = structureGroupId(state);
    var revealed = layerVisibility[group] === false;
    if (revealed) {
      clearLayerDepth();
      layerVisibility[group] = true;
      var layerButton = document.querySelector('#layerButtons [data-layer="' + cssEscape(group) + '"]');
      if (layerButton) syncLayerButton(layerButton);
    }
    selectByName(state.name, { scrollIntoView: false, additive: additive });
    if (!additive) {
      applyIsolate(true);
      var bounds = meshVisibility && meshVisibility.bounds(materialStates.filter(function (item) {
        return selectedNames.has(materialOwner(item.name));
      }));
      if (bounds) {
        var orbit = viewer.getCameraOrbit();
        var rect = viewer.getBoundingClientRect();
        var fieldOfView = viewer.getFieldOfView() * Math.PI / 180;
        var radius = Math.max(0.12, bounds.size.length() * 0.7 /
          (Math.tan(fieldOfView / 2) * Math.min(1, rect.width / rect.height)));
        applyCamera(orbit.theta + "rad " + orbit.phi + "rad " + radius + "m",
          bounds.center.x + "m " + bounds.center.y + "m " + bounds.center.z + "m");
      }
      var layerLabel = layerButton ? layerButton.textContent : group;
      visibilityChanged((revealed ? "Revealed " + layerLabel + ". " : "") + "Selected " + prettifyName(state.name) + ". Surrounding anatomy faded. Go back restores the previous view.");
    }
  }

  function buildBoneList(states) {
    boneList.innerHTML = "";
    searchStates.clear();
    states.forEach(function (state) { searchStates.set(state.name, state); });

    if (!states.length) {
      boneList.innerHTML =
        '<li class="empty-note">No materials found in this model, so click-to-select is unavailable.</li>';
      boneCount.textContent = "";
      boneSearch.style.display = "none";
      return;
    }

    var indexed = states.filter(isIndexedStructure);
    boneCount.textContent = "(" + indexed.length + ")";

    var sorted = indexed.slice().sort(function (a, b) {
      return prettifyName(a.name).localeCompare(prettifyName(b.name));
    });

    var rows = document.createDocumentFragment();
    sorted.forEach(function (state) {
      var li = document.createElement("li");
      var btn = document.createElement("button");
      btn.className = "bone-btn";
      btn.type = "button";
      btn.dataset.mat = state.name;
      btn.setAttribute("aria-pressed", "false");
      btn.textContent = prettifyName(state.name);
      btn.addEventListener("click", function (event) {
        selectIndexedStructure(searchStates.get(state.name), event.ctrlKey);
      });
      btn.addEventListener("keydown", function (event) {
        if (event.ctrlKey && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          selectIndexedStructure(searchStates.get(state.name), true);
        }
      });
      li.appendChild(btn);
      var layerNote = document.createElement("span");
      layerNote.className = "empty-note";
      layerNote.hidden = true;
      li.appendChild(layerNote);
      rows.appendChild(li);
    });
    boneList.appendChild(rows);
  }

  function markBoneListActive(name) {
    Array.prototype.forEach.call(
      boneList.querySelectorAll(".bone-btn"),
      function (b) {
        var active = selectedNames.has(b.dataset.mat);
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", String(active));
      }
    );
    renderSelectionPanels();
  }

  function setIndexState(state, message) {
    boneList.dataset.indexState = state;
    boneList.setAttribute("aria-busy", String(state === "loading"));
    boneCount.textContent = "";
    searchStatus.classList.toggle("visually-hidden", state === "ready" && sceneReady);
    searchStatus.textContent = message;
  }

  function filterStructureList() {
    // The model load handler reapplies the current query after building the index.
    if (boneList.dataset.indexState !== "ready") return;
    var q = boneSearch.value.trim().toLowerCase();
    var shown = 0;

    Array.prototype.forEach.call(boneList.children, function (li) {
      var btn = li.querySelector(".bone-btn");
      if (!btn) return;
      var hidden = String(hiddenStructures.has(btn.dataset.mat));
      if (btn.dataset.dissectionHidden !== hidden) btn.dataset.dissectionHidden = hidden;
      var state = searchStates.get(btn.dataset.mat);
      var group = state && structureGroupId(state);
      var layerHidden = layerVisibility[group] === false;
      var layer = layerHidden && config.structureGroups.find(function (entry) { return entry.id === group; });
      var layerLabel = layer ? layer.label : "";
      if (btn.dataset.hiddenLayer !== layerLabel) {
        btn.dataset.hiddenLayer = layerLabel;
        var layerNote = li.querySelector("span");
        layerNote.hidden = !layerLabel;
        layerNote.textContent = layerLabel ? " — hidden layer: " + layerLabel : "";
        if (layerLabel) btn.setAttribute("aria-label", "Reveal and select " + btn.textContent + " (" + layerLabel + ")");
        else btn.removeAttribute("aria-label");
      }
      var match = !hiddenStructures.has(btn.dataset.mat) &&
        (q ? matchesStructureQuery(btn.textContent, q) : isStructureVisible(state));
      if (document.getElementById("muscleInformationOnly").checked) match = match && hasMuscleInformation(btn.dataset.mat);
      li.style.display = match ? "" : "none";
      if (match) shown++;
    });

    boneCount.textContent = "(" + shown + ")";
    if (!pendingSelection || sceneReady) {
      searchStatus.textContent = shown + " matching structures" + (q ? " for " + boneSearch.value.trim() : "") + "." +
        (sceneReady ? "" : " Choose a result to open it when the model is ready.");
    }
  }
  function cancelPendingSelection() {
    pendingSelection = null;
    filterStructureList();
  }
  boneSearch.addEventListener("input", cancelPendingSelection);
  document.addEventListener("anatomy-cancel-pending", cancelPendingSelection);
  document.getElementById("muscleInformationOnly").addEventListener("change", filterStructureList);

  /* ------------------------------------------------- Click-to-select logic
     camera-controls means dragging orbits the model. We only treat a pointer
     interaction as a "click" if it barely moved, so orbiting never fires a
     selection.                                                            */

  var pointerStart = null;

  viewer.addEventListener("pointerdown", function (event) {
    if (event.button !== 0) { pointerStart = null; return; }
    pointerStart = { x: event.clientX, y: event.clientY };
  });

  viewer.addEventListener("pointerup", function (event) {
    if (event.button !== 0) { pointerStart = null; return; }
    if (!pointerStart) return;

    var dx = Math.abs(event.clientX - pointerStart.x);
    var dy = Math.abs(event.clientY - pointerStart.y);
    pointerStart = null;

    if (dx > CLICK_SLOP || dy > CLICK_SLOP) return;   // it was a drag

    // NOTE: model-viewer expects ABSOLUTE coordinates (clientX/clientY),
    // not coordinates relative to the element.
    if (authorModeOn) {
      captureHotspotPoint(event.clientX, event.clientY);
      return;
    }

    if (!viewer.materialFromPoint) return;

    var mat = viewer.materialFromPoint(event.clientX, event.clientY);

    if (!mat) {
      // Empty space deselects without undoing the student's dissection.
      clearSelection();
      visibilityChanged();
      return;
    }

    selectByName(mat.name || "(unnamed material)", { additive: event.ctrlKey });
  });

  // Context actions share the same selection/removal logic as visible controls.
  var structureActionButtons = [];
  var actionTarget = null, actionOpener = null;
  var actionPopup = document.createElement('div');
  actionPopup.className = 'structure-action-menu'; actionPopup.hidden = true;
  var actionCaption = document.createElement('p'); actionCaption.id = 'structureActionCaption';
  var actionItems = document.createElement('div'); actionItems.id = 'structureActionItems';
  actionItems.setAttribute('role', 'menu'); actionItems.setAttribute('aria-labelledby', actionCaption.id);
  actionPopup.append(actionCaption, actionItems);
  document.querySelector('.stage').appendChild(actionPopup);
  function closeStructureActions(returnFocus) {
    actionPopup.hidden = true;
    structureActionButtons.forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
    if (returnFocus) {
      var opener = actionOpener;
      if (opener && opener.isConnected && !opener.disabled && opener.getClientRects().length) opener.focus();
      else document.getElementById(document.querySelector('dialog[open]') ? 'studySearch' : 'boneSearch').focus();
    }
  }
  function resolveActionName(name) {
    name = materialOwner(name);
    var owners = config && config.attachmentOwners && config.attachmentOwners[name];
    return owners ? (owners.indexOf(selectedName) !== -1 ? selectedName : owners[0]) : name;
  }
  function openStructureActions(name, opener, x, y) {
    name = name && resolveActionName(name);
    if (!name || !materialStates.length || markupModeOn || authorModeOn || !findState(name) || !isStructureVisible(findState(name))) return false;
    actionTarget = name; actionOpener = opener;
    var parent = document.querySelector('dialog[open]') || document.querySelector('.stage');
    parent.appendChild(actionPopup);
    actionCaption.textContent = 'Actions for ' + prettifyName(name);
    actionPopup.hidden = false;
    var box = actionPopup.getBoundingClientRect();
    actionPopup.style.left = Math.max(12, Math.min(x, window.innerWidth - box.width - 12)) + 'px';
    actionPopup.style.top = Math.max(12, Math.min(y, window.innerHeight - box.height - 12)) + 'px';
    structureActionButtons.forEach(function (b) { b.setAttribute('aria-expanded', String(b === opener)); });
    actionItems.querySelector('button').focus(); return true;
  }
  ['Highlight', 'Isolate', 'Ghost Others', 'Remove'].forEach(function (label) {
    var button = document.createElement('button'); button.type = 'button';
    button.setAttribute('role', 'menuitem'); button.textContent = label;
    actionItems.appendChild(button);
    button.addEventListener('click', function () {
      var name = actionTarget; closeStructureActions(false);
      if (!name || markupModeOn || !isStructureVisible(findState(name))) return;
      if (label === 'Remove') hideStructureByName(name);
      else {
        selectByName(name, {scrollIntoView:false});
        if (label === 'Isolate') applyIsolate(false);
        else if (label === 'Ghost Others') applyIsolate(true);
        visibilityChanged(label + ': ' + prettifyName(name) + '.', true);
      }
      closeStructureActions(true);
    });
  });
  actionItems.addEventListener('keydown', function (event) {
    var buttons = Array.from(actionItems.querySelectorAll('button'));
    var index = buttons.indexOf(document.activeElement);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      var next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
      buttons[next].focus();
    }
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeStructureActions(true); }
    if (event.key === 'Tab') { event.preventDefault(); closeStructureActions(true); }
  });
  function actionNameFromElement(target) {
    var result = target.closest('.bone-btn, [data-study-key^="structure:"]');
    if (result) return result.dataset.mat || result.getAttribute('data-study-key').slice('structure:'.length);
    if (target === viewer || viewer.contains(target)) return selectedName;
    return null;
  }
  document.addEventListener('contextmenu', function (event) {
    var name = actionNameFromElement(event.target);
    if ((event.target === viewer || viewer.contains(event.target)) && !event.target.closest('.hotspot')) {
      var material = !markupModeOn && viewer.materialFromPoint && viewer.materialFromPoint(event.clientX, event.clientY);
      name = material && material.name;
    }
    if (name && openStructureActions(name, event.target, event.clientX, event.clientY)) event.preventDefault();
  });
  document.addEventListener('keydown', function (event) {
    if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
      var name = actionNameFromElement(event.target), bounds = event.target.getBoundingClientRect();
      if (name && openStructureActions(name, event.target, bounds.left + 12, bounds.top + 12)) event.preventDefault();
    }
  });
  document.addEventListener('pointerdown', function (event) { if (!actionPopup.hidden && !actionPopup.contains(event.target)) closeStructureActions(false); });
  window.addEventListener('resize', function () { closeStructureActions(false); });
  document.addEventListener('anatomy-markup', function () { closeStructureActions(false); updateStructureActionButtons(); });
  document.addEventListener('anatomy-visibility', updateStructureActionButtons);
  document.querySelector('dialog').addEventListener('close', function () { closeStructureActions(false); });
  function updateStructureActionButtons() {
    structureActionButtons.forEach(function (b) { b.disabled = !selectedName || markupModeOn || authorModeOn; });
  }
  [selectionName.parentElement, document.querySelector('dialog')].forEach(function (parent) {
    var button = document.createElement('button'); button.type = 'button';
    button.className = 'btn structure-actions-button'; button.textContent = 'Structure actions';
    button.setAttribute('aria-haspopup', 'menu'); button.setAttribute('aria-controls', actionItems.id); button.setAttribute('aria-expanded', 'false');
    button.disabled = true; structureActionButtons.push(button);
    var tips = parent.querySelector('#screenReaderTipsTitle');
    if (tips) parent.insertBefore(button, tips.closest('section')); else parent.insertBefore(button, parent.querySelector('section'));
    button.addEventListener('click', function () { var r = button.getBoundingClientRect(); openStructureActions(selectedName, button, r.left, r.bottom); });
  });

  function hideStageHint() {
    if (stageHint) stageHint.classList.add("is-hidden");
  }

  /* -------------------------------------------------------------- Hotspots */

  function buildHotspots(hotspots) {
    Array.prototype.forEach.call(
      viewer.querySelectorAll("[slot^='hotspot-']"),
      function (el) { el.remove(); }
    );
    hotspotList.innerHTML = "";
    hotspotData = hotspots.map(normalizeAnnotation);

    if (!hotspotData.length) {
      showEmptyAnnotationMessage();
      updateAnnotationControls();
      return;
    }

    hotspotData.forEach(function (h) {
      addHotspotToScene(h);
      addHotspotToSidebar(h);
    });

    updateAnnotationVisibility();
    updateAnnotationControls();
  }

  function normalizeAnnotation(h) {
    var supported = ["landmark", "origin", "insertion", "note"];
    var type = supported.indexOf(h.type) !== -1 ? h.type : "landmark";
    return {
      id: String(h.id || "h" + Date.now() + (++hotspotCounter)),
      type: type,
      label: String(h.label || annotationTypeLabel(type)),
      muscle: h.muscle ? String(h.muscle) : "",
      description: h.description ? String(h.description) : "",
      position: String(h.position || "0 0 0"),
      normal: h.normal ? String(h.normal) : ""
    };
  }

  function annotationTypeLabel(type) {
    return {
      landmark: "Bone landmark",
      origin: "Muscle origin",
      insertion: "Muscle insertion",
      note: "General note"
    }[type] || "Annotation";
  }

  function showEmptyAnnotationMessage() {
    hotspotList.innerHTML =
      '<li class="empty-note">No annotations yet. Use Author Mode to add some.</li>';
  }

  function addHotspotToScene(h) {
    var wrapper = document.createElement("button");
    wrapper.type = "button";
    wrapper.className = "hotspot hotspot--" + h.type;
    wrapper.dataset.hotspotId = h.id;
    wrapper.dataset.annotationType = h.type;
    wrapper.setAttribute("slot", "hotspot-" + h.id);
    wrapper.dataset.position = h.position;
    if (h.normal) wrapper.dataset.normal = h.normal;

    var pin = document.createElement("div");
    pin.className = "hotspot__pin";

    var label = document.createElement("div");
    label.className = "hotspot__label";

    var type = document.createElement("span");
    type.className = "hotspot__type";
    type.textContent = annotationTypeLabel(h.type);

    var title = document.createElement("span");
    title.className = "hotspot__title";
    title.textContent = h.label;

    label.appendChild(type);
    label.append(" ", title);

    if (h.muscle) {
      var muscle = document.createElement("span");
      muscle.className = "hotspot__detail";
      muscle.textContent = h.muscle;
      label.append(" ", muscle);
    }

    if (h.description) {
      var description = document.createElement("span");
      description.className = "hotspot__detail";
      description.textContent = h.description;
      label.append(" ", description);
    }

    // Keep the same ordered name when the visible label is closed.
    wrapper.setAttribute("aria-label", Array.from(label.children, function (part) {
      return part.textContent;
    }).join(". "));
    wrapper.appendChild(pin);
    wrapper.appendChild(label);
    wrapper.addEventListener("click", function () { focusHotspot(h.id); });
    viewer.appendChild(wrapper);
  }

  function addHotspotToSidebar(h) {
    var empty = hotspotList.querySelector(".empty-note");
    if (empty) empty.remove();

    var li = document.createElement("li");
    li.dataset.annotationType = h.type;
    li.dataset.annotationId = h.id;
    var btn = document.createElement("button");
    btn.className = "hotspot-btn hotspot-btn--" + h.type;
    btn.type = "button";
    btn.title = annotationTypeLabel(h.type) + ": " + h.label;

    var marker = document.createElement("span");
    marker.className = "hotspot-btn__marker";

    var text = document.createElement("span");
    text.className = "hotspot-btn__text";

    var label = document.createElement("span");
    label.className = "hotspot-btn__label";
    label.textContent = h.label;
    text.appendChild(label);

    var detailText = h.muscle || annotationTypeLabel(h.type);
    var detail = document.createElement("span");
    detail.className = "hotspot-btn__detail";
    detail.textContent = detailText;
    text.appendChild(detail);
    if (h.description) {
      var description = document.createElement("span");
      description.className = "hotspot-btn__description";
      description.textContent = h.description;
      text.appendChild(description);
    }

    btn.appendChild(marker);
    btn.appendChild(text);
    btn.addEventListener("click", function () { focusHotspot(h.id); });

    li.appendChild(btn);
    hotspotList.appendChild(li);
  }

  annotationFilters.addEventListener("click", function (event) {
    var btn = event.target.closest("[data-annotation-filter]");
    if (!btn) return;

    var type = btn.dataset.annotationFilter;
    annotationVisibility[type] = !annotationVisibility[type];
    btn.classList.toggle("is-active", annotationVisibility[type]);
    btn.setAttribute("aria-pressed", annotationVisibility[type] ? "true" : "false");
    updateAnnotationVisibility();
  });

  function updateAnnotationVisibility() {
    Array.prototype.forEach.call(
      viewer.querySelectorAll(".hotspot[data-annotation-type]"),
      function (el) {
        el.classList.toggle("is-filtered", hiddenStructures.size > 0 || !annotationVisibility[el.dataset.annotationType]);
      }
    );

    Array.prototype.forEach.call(
      hotspotList.querySelectorAll("[data-annotation-type]"),
      function (el) {
        el.hidden = !annotationVisibility[el.dataset.annotationType];
        var button = el.querySelector("button");
        if (button) button.disabled = hiddenStructures.size > 0;
      }
    );
  }

  function updateAnnotationControls() {
    downloadAnnotationsBtn.disabled = hotspotData.length === 0;
  }

  function focusHotspot(id) {
    var el = viewer.querySelector('[data-hotspot-id="' + cssEscape(id) + '"]');
    if (!el) return;

    Array.prototype.forEach.call(
      viewer.querySelectorAll(".hotspot"),
      function (h) { h.classList.remove("is-focused"); }
    );
    el.classList.add("is-focused");
    if (window.AnatomyAccessibility) window.AnatomyAccessibility.prioritizeMarker(id);

    var pos = el.dataset.position.split(" ").map(Number);
    if (pos.length === 3 && pos.every(function (n) { return !isNaN(n); })) {
      viewer.cameraTarget = pos[0] + "m " + pos[1] + "m " + pos[2] + "m";
    }

    window.setTimeout(function () { el.classList.remove("is-focused"); }, 2200);
  }

  /* ----------------------------------------------------------- Author Mode */

  authorModeBtn.addEventListener("click", function () {
    setAuthorMode(!authorModeOn);
  });

  function setAuthorMode(enabled) {
    authorModeOn = enabled;
    authorModeBtn.setAttribute("aria-pressed", String(enabled));
    authorModeBtn.classList.toggle("btn--active", authorModeOn);
    authorBanner.classList.toggle("is-active", authorModeOn);
    authorPanel.classList.toggle("is-active", authorModeOn);
    if (enabled) annotationLabel.focus();
    else if (authorPanel.contains(document.activeElement)) authorModeBtn.focus();
  }

  [annotationType, annotationLabel, annotationMuscle, annotationDescription]
    .forEach(function (field) {
      field.addEventListener("input", updatePendingAnnotation);
      field.addEventListener("change", updatePendingAnnotation);
    });

  var coordinateFields = document.createElement("fieldset");
  coordinateFields.className = "author-coordinate-fields";
  coordinateFields.innerHTML = '<legend>Place annotation with coordinates</legend>' +
    '<p>Enter model-space coordinates in meters. Use an existing annotation JSON record as a reference. Placement still needs visual and anatomical review.</p>' +
    '<label for="authorPosition">Position: X Y Z</label><input id="authorPosition" type="text" placeholder="0 1.5 0">' +
    '<label for="authorNormal">Surface normal: X Y Z</label><input id="authorNormal" type="text" value="0 1 0">' +
    '<button type="button" class="btn" id="useAuthorCoordinatesBtn">Use coordinates</button>' +
    '<p id="authorCoordinateStatus" role="status"></p>';
  authorPanel.querySelector(".author-form").appendChild(coordinateFields);
  document.getElementById("useAuthorCoordinatesBtn").addEventListener("click", function () {
    var position = document.getElementById("authorPosition").value.trim().split(/\s+/).map(Number);
    var normal = document.getElementById("authorNormal").value.trim().split(/\s+/).map(Number);
    var status = document.getElementById("authorCoordinateStatus");
    if (position.length !== 3 || normal.length !== 3 || !position.concat(normal).every(Number.isFinite) || normal.every(function (n) { return n === 0; })) {
      status.textContent = "Enter three finite numbers in each field and a nonzero surface normal.";
      return;
    }
    var length = Math.hypot.apply(Math, normal);
    if (!Number.isFinite(length) || length === 0) { status.textContent = "Enter a finite, nonzero surface normal."; return; }
    pendingPoint = { id: "h" + Date.now() + (++hotspotCounter), position: position.join(" "), normal: normal.map(function (n) { return n / length; }).join(" ") };
    updatePendingAnnotation();
    status.textContent = "Coordinates ready. Use Add to View to preview this session annotation.";
    previewAnnotationBtn.focus();
  });

  var downloadNotesBtn = document.createElement("button");
  downloadNotesBtn.type = "button";
  downloadNotesBtn.className = "markup-tool";
  downloadNotesBtn.id = "downloadNotesBtn";
  downloadNotesBtn.textContent = "Download typed notes";
  downloadMarkupBtn.parentElement.insertBefore(downloadNotesBtn, downloadMarkupBtn);
  downloadNotesBtn.addEventListener("click", function () {
    var notes = markupOperations.filter(function (op) { return op.type === "text"; });
    if (!notes.length) { setMarkupStatus("Add a typed label before downloading notes."); return; }
    var lines = [config && config.label || "Anatomy model", "Typed labels in the frozen view. Percentages describe image position, not anatomical coordinates.", ""];
    notes.forEach(function (op) { lines.push(op.text + " — horizontal " + Math.round(op.point.x * 100) + "%, vertical " + Math.round(op.point.y * 100) + "%"); });
    lines.push("", "Freehand pen strokes are not included in this text file.");
    downloadBlob(new Blob([lines.join("\n") + "\n"], {type:"text/plain;charset=utf-8"}), slugify(config && config.label || "anatomy-model") + "-typed-notes.txt");
    setMarkupStatus("Typed notes downloaded as text.");
  });

  function captureHotspotPoint(clientX, clientY) {
    var hit = viewer.positionAndNormalFromPoint(clientX, clientY);

    if (!hit) {
      authorSnippet.textContent = "// no surface hit — click directly on the model";
      pendingPoint = null;
      pendingAnnotation = null;
      previewAnnotationBtn.disabled = true;
      copySnippetBtn.disabled = true;
      return;
    }

    hotspotCounter += 1;

    var p = hit.position;
    var n = hit.normal;
    pendingPoint = {
      id: "h" + Date.now() + hotspotCounter,
      position: p.x.toFixed(3) + " " + p.y.toFixed(3) + " " + p.z.toFixed(3),
      normal: n.x.toFixed(3) + " " + n.y.toFixed(3) + " " + n.z.toFixed(3)
    };

    updatePendingAnnotation();
  }

  function updatePendingAnnotation() {
    if (!pendingPoint) return;

    var type = annotationType.value;
    var label = annotationLabel.value.trim();
    var fallback = {
      landmark: "NAME THIS LANDMARK",
      origin: "NAME THIS ORIGIN",
      insertion: "NAME THIS INSERTION",
      note: "NAME THIS NOTE"
    }[type];

    pendingAnnotation = {
      id: pendingPoint.id,
      type: type,
      label: label || fallback,
      position: pendingPoint.position,
      normal: pendingPoint.normal
    };

    var muscle = annotationMuscle.value.trim();
    var description = annotationDescription.value.trim();
    if (muscle) pendingAnnotation.muscle = muscle;
    if (description) pendingAnnotation.description = description;

    authorSnippet.textContent = JSON.stringify(pendingAnnotation, null, 2);
    previewAnnotationBtn.disabled = false;
    copySnippetBtn.disabled = false;
  }

  previewAnnotationBtn.addEventListener("click", function () {
    if (!pendingAnnotation) return;

    var annotation = normalizeAnnotation(pendingAnnotation);
    hotspotData.push(annotation);
    addHotspotToScene(annotation);
    addHotspotToSidebar(annotation);
    updateAnnotationVisibility();
    updateAnnotationControls();

    pendingPoint = null;
    pendingAnnotation = null;
    authorSnippet.textContent = "// annotation added to this view — click another point to continue";
    previewAnnotationBtn.disabled = true;
    copySnippetBtn.disabled = true;
  });

  copySnippetBtn.addEventListener("click", function () {
    var text = authorSnippet.textContent;

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        var original = copySnippetBtn.textContent;
        copySnippetBtn.textContent = "Copied!";
        window.setTimeout(function () { copySnippetBtn.textContent = original; }, 1200);
      }).catch(function () {
        authorSnippet.textContent = text + "\n\n// Clipboard blocked — select the text above manually.";
      });
    } else {
      authorSnippet.textContent = text + "\n\n// Clipboard unavailable — select the text above manually.";
    }
  });

  downloadAnnotationsBtn.addEventListener("click", function () {
    if (!hotspotData.length) return;

    var payload = JSON.stringify({ hotspots: hotspotData }, null, 2) + "\n";
    var blob = new Blob([payload], { type: "application/json" });
    var filename = slugify(config && config.label || "anatomy-model") + "-annotations.json";
    downloadBlob(blob, filename);
    setTemporaryButtonText(downloadAnnotationsBtn, "Downloaded!", 1400);
  });

  /* ---------------------------------------------------------------- Utils */

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function slugify(value) {
    return String(value)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "anatomy-model";
  }

  function formatFileSize(bytes) {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  function setTemporaryButtonText(button, text, duration) {
    var original = button.textContent;
    button.textContent = text;
    window.setTimeout(function () { button.textContent = original; }, duration);
  }

  function cssEscape(value) {
    if (window.CSS && window.CSS.escape) return window.CSS.escape(value);
    return String(value).replace(/["\\]/g, "\\$&");
  }

  /* ------------------------------------------------------------------- Go */

  // Session-only viewer undo. Editing text keeps browser-native undo, while
  // frozen drawing uses the existing markup action stack.
  var viewerUndoStack = [], undoButtons = [], modelResetButtons = [], undoRestoring = false;
  var undoDepth = 0, undoBefore = null, undoLabel = '';
  var undoEvents = new WeakSet();
  function viewerSnapshot() {
    var orbit = viewer.getCameraOrbit();
    var target = viewer.getCameraTarget();
    return {selected:Array.from(selectedNames),primary:selectedName,hidden:Array.from(hiddenStructures),
      hideHistory:hideHistory.slice(),layers:Object.assign({},layerVisibility),depth:layerDepth,mode:viewMode,endpoint:attachmentEndpoint,
      orbit:orbit.theta + "rad " + orbit.phi + "rad " + orbit.radius + "m",target:target.x + "m " + target.y + "m " + target.z + "m",
      preset:Array.from(presetList.querySelectorAll('.preset-btn')).findIndex(function (b) { return b.classList.contains('is-active'); })};
  }
  function updateUndoButtons() {
    undoButtons.forEach(function (b) {
      b.disabled = !materialStates.length || (markupModeOn ? markupUndoBtn.disabled : !viewerUndoStack.length);
      b.title = markupModeOn ? 'Undo the last markup action' : viewerUndoStack.length ? 'Undo: ' + viewerUndoStack[viewerUndoStack.length - 1].label : 'No viewer actions to undo';
    });
    modelResetButtons.forEach(function (b) { b.disabled = !materialStates.length || markupModeOn; });
  }
  function beginViewerAction(event) {
    if (undoRestoring || !materialStates.length || markupModeOn || !event.target.closest('.app')) return;
    if (event.type === 'pointerup' && event.target !== viewer && !viewer.contains(event.target)) return;
    if (event.type === 'keydown' && (['Enter',' '].indexOf(event.key) === -1 || !event.target.closest('button'))) return;
    if (event.target.closest('[data-viewer-undo]')) return;
    undoEvents.add(event);
    if (undoDepth++ === 0) {
      undoBefore = viewerSnapshot();
      var button = event.target.closest('button');
      undoLabel = button ? button.textContent.trim().slice(0,100) : 'structure selection';
    }
  }
  function endViewerAction(event) {
    if (!undoEvents.has(event)) return;
    undoEvents.delete(event);
    if (--undoDepth !== 0) return;
    if (JSON.stringify(undoBefore) !== JSON.stringify(viewerSnapshot())) {
      viewerUndoStack.push({state:undoBefore,label:undoLabel});
      if (viewerUndoStack.length > 40) viewerUndoStack.shift();
      updateUndoButtons();
    }
    undoBefore = null;
  }
  function undoViewerAction() {
    if (markupModeOn) { if (!markupUndoBtn.disabled) markupUndoBtn.click(); return; }
    var entry = viewerUndoStack.pop();
    if (!entry) return;
    undoRestoring = true;
    try {
      var s = entry.state;
      if (s.filters) {
        boneSearch.value = s.filters.search;
        document.getElementById('muscleInformationOnly').checked = s.filters.informationOnly;
        var studySearch = document.getElementById('studySearch');
        if (studySearch) { studySearch.value = s.filters.study; studySearch.dispatchEvent(new Event('input',{bubbles:true})); }
      }
      hiddenStructures = new Set(s.hidden); hideHistory = s.hideHistory.slice();
      layerDepth = s.depth === undefined ? null : s.depth;
      layerVisibility = Object.assign({},s.layers);
      document.querySelectorAll('#layerButtons [data-layer]').forEach(function (b) {
        var on = layerVisibility[b.dataset.layer] !== false;
        b.setAttribute('aria-pressed',String(on)); b.classList.toggle('is-active',on);
      });
      selectedNames = new Set(s.selected); selectedName = s.primary; viewMode = s.mode; attachmentEndpoint = s.endpoint || null;
      if (selectedName) selectByName(selectedName,{refresh:true,scrollIntoView:false});
      else clearSelection();
      if (s.mode === 'all') restoreView();
      updateLayerDepthControls();
      showAllBtn.disabled = !selectedName && !hiddenStructures.size;
      if (s.orbit === null) viewer.removeAttribute('camera-orbit');
      if (s.target === null) viewer.removeAttribute('camera-target');
      applyCamera(s.orbit,s.target);
      setActivePreset(presetList.querySelectorAll('.preset-btn')[s.preset] || null);
      closeStructureActions(false);
      visibilityChanged('Undid ' + entry.label + '.');
    } finally {
      undoRestoring = false; updateUndoButtons();
      if (document.activeElement && document.activeElement.matches('[data-viewer-undo]:disabled')) {
        document.getElementById(document.querySelector('dialog[open]') ? 'studySearch' : 'boneSearch').focus();
      }
    }
  }
  ['click','keydown','pointerup'].forEach(function (type) {
    document.addEventListener(type,beginViewerAction,true);
    document.addEventListener(type,endViewerAction);
  });
  document.addEventListener('keydown',function (event) {
    if (event.ctrlKey && event.altKey && !event.shiftKey && event.key.toLowerCase() === 'r' && !(event.getModifierState && event.getModifierState('AltGraph'))) {
      if (event.target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])')) return;
      if (materialStates.length && !markupModeOn) { event.preventDefault(); modelResetButtons[0].click(); }
      return;
    }
    if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'z') return;
    if (event.target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"])')) return;
    if (markupModeOn || viewerUndoStack.length) { event.preventDefault(); undoViewerAction(); }
  });
  var historyRow = document.createElement('div');
  historyRow.className = 'viewer-history-controls';
  historyRow.setAttribute('role','group'); historyRow.setAttribute('aria-label','Undo and reset model');
  historyRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px';
  document.getElementById('openStudyBtn').parentElement.appendChild(historyRow);
  [document.querySelector('.sidebar__footer'),document.querySelector('dialog'),historyRow].forEach(function (parent) {
    var b = document.createElement('button'); b.type = 'button'; b.className = 'btn';
    b.dataset.viewerUndo = 'true'; b.textContent = parent === historyRow ? 'Go back (undo)' : 'Go back (undo last action)'; b.disabled = true;
    b.setAttribute('aria-keyshortcuts','Control+Z Meta+Z'); b.style.minHeight = '44px';
    if (parent.tagName === 'DIALOG') parent.insertBefore(b,parent.querySelector('#screenReaderTipsTitle').closest('section'));
    else parent.insertBefore(b,parent.firstChild);
    b.addEventListener('click',undoViewerAction); undoButtons.push(b);
    var reset = document.createElement('button'); reset.type = 'button'; reset.className = 'btn';
    reset.dataset.modelReset = 'true'; reset.textContent = 'Reset model'; reset.disabled = true;
    reset.setAttribute('aria-keyshortcuts','Control+Alt+R'); reset.style.minHeight = '44px';
    reset.title = 'Ctrl+Alt+R: restore starting layers, structures and camera; clear selection and search. Undo reverses the reset. Resume 3D before resetting a frozen view.';
    b.insertAdjacentElement('afterend',reset); reset.addEventListener('click',resetModel); modelResetButtons.push(reset);
  });
  function resetModel() {
    if (!materialStates.length || markupModeOn) return;
    // Only a full reset adds filter state and the actual dragged camera to its
    // undo entry; ordinary actions retain the established history semantics.
    var studySearch = document.getElementById('studySearch');
    if (undoBefore) {
      undoBefore.filters = {search:boneSearch.value,informationOnly:document.getElementById('muscleInformationOnly').checked,study:studySearch ? studySearch.value : ''};
    }
    hiddenStructures.clear(); hideHistory = [];
    clearLayerDepth();
    (config.structureGroups || []).forEach(function (group) { layerVisibility[group.id] = group.visible !== false; });
    document.querySelectorAll('#layerButtons [data-layer]').forEach(function (b) {
      var on = layerVisibility[b.dataset.layer] !== false;
      b.setAttribute('aria-pressed',String(on)); b.classList.toggle('is-active',on);
    });
    boneSearch.value = ''; document.getElementById('muscleInformationOnly').checked = false;
    if (studySearch) { studySearch.value = ''; studySearch.dispatchEvent(new Event('input',{bubbles:true})); }
    clearSelection(); restoreView();
    applyCamera(defaultOrbit,defaultTarget); setActivePreset(defaultPresetButton);
    showAllBtn.disabled = true;
    visibilityChanged('Model reset to its starting layers and camera. Removed structures restored; selection and search cleared. Go back or Ctrl+Z reverses this reset.');
  }
  var historyHelp = document.createElement('p');
  historyHelp.textContent = 'Go back (Ctrl+Z) undoes supported model actions. Reset model (Ctrl+Alt+R) restores starting anatomy layers, removed structures and camera, and clears selection and search. Reset model can be undone. Reset View changes only the camera. While drawing, Ctrl+Z undoes marks; resume 3D before resetting the model.';
  document.querySelector('#screenReaderTipsTitle').closest('section').appendChild(historyHelp);
  viewer.addEventListener('load',function () { queueMicrotask(updateUndoButtons); });
  document.addEventListener('anatomy-markup',updateUndoButtons);
  new MutationObserver(updateUndoButtons).observe(markupUndoBtn,{attributes:true,attributeFilter:['disabled']});
  window.AnatomyHistory = {undo:undoViewerAction,state:function () { return {count:viewerUndoStack.length,label:viewerUndoStack.length ? viewerUndoStack[viewerUndoStack.length-1].label : null}; }};

  init();

})();
