/* One model per document. Cache only versioned, immutable compressed assets.
   Keep the GLB route available for older browsers and incomplete deployments. */
(function () {
  "use strict";
  const label = document.getElementById("loadingText");
  const bar = document.getElementById("modelProgress");
  const percent = document.getElementById("modelPercent");
  let objectUrl;

  function phase(message) {
    label.textContent = message;
    bar.hidden = true;
    percent.textContent = "";
  }

  function progress(value) {
    const whole = Math.min(100, Math.floor(value * 100));
    if (!bar.hidden && bar.value === whole) return;
    bar.hidden = false;
    bar.value = whole;
    percent.textContent = whole + "%";
  }

  async function download(asset) {
    const response = await fetch(asset.url, {cache: "force-cache"});
    if (!response.ok || !response.body) throw new Error("Download unavailable");
    let bytes = 0;
    const counter = new TransformStream({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        progress(bytes / asset.bytes);
        controller.enqueue(chunk);
      }
    });
    const stream = response.body.pipeThrough(counter).pipeThrough(new DecompressionStream("gzip"));
    const blob = await new Response(stream, {headers: {"Content-Type": "model/gltf-binary"}}).blob();
    if (bytes !== asset.bytes || blob.size !== asset.originalBytes) throw new Error("Incomplete model");
    return URL.createObjectURL(blob);
  }

  window.loadAnatomyModel = async function (viewer, config, onError) {
    function retryOriginal() {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
      window.loadAnatomyModel(viewer, {glb: config.glb}, onError);
    }
    const asset = config.transfer;
    viewer.setAttribute("loading", "eager");
    if (asset && window.DecompressionStream && window.TransformStream) {
      phase("Downloading model");
      progress(0);
      try {
        objectUrl = await download(asset);
        phase("Preparing 3D view…");
        viewer.addEventListener("error", retryOriginal, {once: true});
        viewer.addEventListener("load", function () {
          viewer.removeEventListener("error", retryOriginal);
        }, {once: true});
        viewer.src = objectUrl;
        return;
      } catch (error) {
        viewer.removeEventListener("error", retryOriginal);
        console.warn("Using the original anatomy model.", error);
      }
    }
    phase("Loading original model");
    bar.setAttribute("aria-label", "Model loading");
    function update(event) {
      const value = event.detail.totalProgress;
      if (value >= 1) {
        viewer.removeEventListener("progress", update);
        phase("Preparing 3D view…");
      } else if (Number.isFinite(value)) progress(value);
    }
    viewer.addEventListener("progress", update);
    viewer.addEventListener("error", function (event) {
      // The viewer can report final progress after a failed GLB request.
      viewer.removeEventListener("progress", update);
      onError(event);
    }, {once: true});
    viewer.src = config.glb;
  };

  window.addEventListener("pagehide", function (event) {
    if (!event.persisted && objectUrl) URL.revokeObjectURL(objectUrl);
  });
}());
