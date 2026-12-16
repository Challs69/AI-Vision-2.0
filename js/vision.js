(function (global) {
  "use strict";

  const VisionMate = (global.VisionMate = global.VisionMate || {});

  const HAZARD_CLASSES = new Set([
    "person",
    "bicycle",
    "car",
    "motorcycle",
    "bus",
    "truck",
    "traffic light",
    "stop sign",
    "fire hydrant",
    "dog",
  ]);

  const OBSTACLE_CLASSES = new Set([
    "chair",
    "couch",
    "dining table",
    "bench",
    "bed",
    "potted plant",
    "suitcase",
    "backpack",
    "refrigerator",
    "tv",
    "toilet",
    "sink",
  ]);

  /**
   * Runs real-time COCO-SSD object detection, spatial mapping,
   * approaching-hazard detection, and hybrid monitoring change tracking.
   */
  class VisionEngine {
    constructor(videoEl, canvasEl) {
      this.videoEl = videoEl;
      this.canvasEl = canvasEl;
      this.ctx = canvasEl ? canvasEl.getContext("2d") : null;
      this.model = null;
      this.modelReady = false;
      this.minConfidence = 0.5;
      this.latestDetections = [];
      this.previousAreaByKey = new Map();
      this.announcedCooldowns = new Map();
      this.lastFrameKeys = new Set();
    }

    async loadModel() {
      if (this.modelReady && this.model) return;
      if (!global.cocoSsd || typeof global.cocoSsd.load !== "function") {
        throw new Error(
          "TensorFlow.js COCO-SSD model failed to load. Check internet connection for initial model download."
        );
      }
      this.model = await global.cocoSsd.load({ base: "lite_mobilenet_v2" });
      this.modelReady = true;
    }

    setMinConfidence(value) {
      const num = Number(value);
      if (!Number.isNaN(num)) {
        this.minConfidence = Math.min(0.9, Math.max(0.2, num));
      }
    }

    resetTracking() {
      this.latestDetections = [];
      this.previousAreaByKey.clear();
      this.announcedCooldowns.clear();
      this.lastFrameKeys.clear();
      this.clearOverlay();
    }

    clearOverlay() {
      if (!this.canvasEl || !this.ctx) return;
      this.ctx.clearRect(0, 0, this.canvasEl.width, this.canvasEl.height);
    }

    /**
     * Runs one detection pass on the live video element and enriches
     * each detection with spatial zone, proximity, hazard priority,
     * and whether it appears to be approaching the camera.
     */
    async detectFrame() {
      if (!this.modelReady || !this.model || !this.videoEl || this.videoEl.videoWidth === 0) {
        return [];
      }

      const raw = await this.model.detect(this.videoEl, 12, this.minConfidence);
      const vw = this.videoEl.videoWidth;
      const vh = this.videoEl.videoHeight;
      const frameArea = vw * vh || 1;

      const nextAreas = new Map();

      const enriched = raw
        .filter((item) => item.score >= this.minConfidence)
        .map((item) => {
          const [x, y, w, h] = item.bbox;
          const centerX = (x + w / 2) / vw;
          const areaRatio = (w * h) / frameArea;
          const heightRatio = h / vh;

          let zone = "directly in front of you";
          let shortZone = "center";
          if (centerX < 0.34) {
            zone = "on your left";
            shortZone = "left";
          } else if (centerX > 0.66) {
            zone = "on your right";
            shortZone = "right";
          }

          let proximity = "further away";
          if (areaRatio >= 0.22 || heightRatio >= 0.65) {
            proximity = "very close";
          } else if (areaRatio >= 0.07 || heightRatio >= 0.35) {
            proximity = "nearby";
          }

          const trackKey = `${item.class}:${shortZone}`;
          const prevArea = this.previousAreaByKey.get(trackKey);
          const isApproaching =
            typeof prevArea === "number" &&
            areaRatio > 0.05 &&
            areaRatio - prevArea > 0.025 &&
            areaRatio / Math.max(prevArea, 0.01) >= 1.25;

          const existingMax = nextAreas.get(trackKey) || 0;
          if (areaRatio > existingMax) {
            nextAreas.set(trackKey, areaRatio);
          }

          const isHazard = HAZARD_CLASSES.has(item.class);
          const isObstacle = OBSTACLE_CLASSES.has(item.class);
          const priorityScore =
            (isApproaching ? 4 : 0) +
            (isHazard ? 3 : isObstacle ? 2 : 1) +
            (proximity === "very close" ? 3 : proximity === "nearby" ? 1.5 : 0) +
            (shortZone === "center" ? 1.5 : 0);

          return {
            label: item.class,
            score: item.score,
            bbox: item.bbox,
            zone,
            shortZone,
            proximity,
            areaRatio,
            isHazard,
            isObstacle,
            isApproaching,
            trackKey,
            centerDistance: Math.abs(centerX - 0.5),
            priorityScore,
          };
        })
        .sort((a, b) => b.priorityScore - a.priorityScore);

      this.previousAreaByKey = nextAreas;
      this.latestDetections = enriched;
      this._drawOverlay(enriched, vw, vh);
      return enriched;
    }

    _drawOverlay(detections, vw, vh) {
      if (!this.canvasEl || !this.ctx) return;
      if (this.canvasEl.width !== vw || this.canvasEl.height !== vh) {
        this.canvasEl.width = vw;
        this.canvasEl.height = vh;
      }

      const ctx = this.ctx;
      ctx.clearRect(0, 0, vw, vh);

      detections.forEach((det) => {
        const [x, y, w, h] = det.bbox;
        const color =
          det.isApproaching || (det.isHazard && det.proximity !== "further away")
            ? "#ef4444"
            : det.isHazard || det.isObstacle
            ? "#facc15"
            : "#38bdf8";

        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(3, Math.round(vw / 320));
        ctx.strokeRect(x, y, w, h);

        const badgeText = `${det.label} ${Math.round(det.score * 100)}% (${det.shortZone})`;
        ctx.font = `bold ${Math.max(14, Math.round(vw / 55))}px system-ui, sans-serif`;
        const textWidth = ctx.measureText(badgeText).width;
        const boxHeight = Math.max(24, Math.round(vw / 36));
        const labelY = y > boxHeight + 4 ? y - boxHeight : y;

        ctx.fillStyle = "rgba(9, 13, 22, 0.86)";
        ctx.fillRect(x, labelY, textWidth + 14, boxHeight);

        ctx.fillStyle = color;
        ctx.fillText(badgeText, x + 7, labelY + boxHeight - 7);
      });
    }

    /**
     * Evaluates the latest detections for hybrid continuous monitoring.
     * Prioritizes approaching hazards, center obstacles, and newly appearing objects,
     * while suppressing repetitive announcements using per-object cooldowns.
     */
    evaluateMonitoringAnnouncement(options = {}) {
      const hazardsOnly = Boolean(options.hazardsOnly);
      const now = Date.now();
      const detections = this.latestDetections;
      const currentKeys = new Set(detections.map((d) => d.trackKey));

      if (detections.length === 0) {
        this.lastFrameKeys = currentKeys;
        return null;
      }

      const candidates = detections.filter((det) => {
        if (hazardsOnly) {
          return det.isHazard || det.isApproaching || det.proximity === "very close";
        }
        return true;
      });

      for (const det of candidates) {
        const cooldownMs = det.isApproaching ? 4500 : det.isHazard ? 9000 : 14000;
        const lastAnnouncedAt = this.announcedCooldowns.get(det.trackKey) || 0;
        const isNew = !this.lastFrameKeys.has(det.trackKey);

        if (now - lastAnnouncedAt < cooldownMs) {
          continue;
        }

        // Skip distant non-hazard objects if they were already present
        if (!isNew && !det.isApproaching && det.proximity === "further away" && !det.isHazard) {
          continue;
        }

        this.announcedCooldowns.set(det.trackKey, now);
        this.lastFrameKeys = currentKeys;

        return {
          text: this._formatMonitoringPhrase(det),
          isHazard: det.isHazard || det.isApproaching || det.proximity === "very close",
        };
      }

      this.lastFrameKeys = currentKeys;
      return null;
    }

    _formatMonitoringPhrase(det) {
      const article = /^[aeiou]/i.test(det.label) ? "An" : "A";
      if (det.isApproaching) {
        return `Caution. There is ${article.toLowerCase()} ${det.label} approaching ${det.zone}.`;
      }
      if (det.shortZone === "center" && (det.isObstacle || det.proximity === "very close")) {
        return `${article} ${det.label} is directly in front of you.`;
      }
      if (det.isObstacle && det.proximity !== "further away") {
        return `There is an obstacle, ${article.toLowerCase()} ${det.label}, ${det.zone}.`;
      }
      if (det.isHazard) {
        return `${article} ${det.label} is ${det.proximity} ${det.zone}.`;
      }
      return `${article} ${det.label} detected ${det.zone}.`;
    }

    /**
     * Produces natural spoken responses for voice commands.
     */
    buildSceneDescription(mode = "describe") {
      const detections = this.latestDetections;
      if (!detections || detections.length === 0) {
        return "I don't see any recognized objects in front of the camera right now. Try panning slowly or moving to brighter lighting.";
      }

      if (mode === "identify") {
        const central = detections
          .slice()
          .sort((a, b) => a.centerDistance - b.centerDistance)[0];
        const confidence = Math.round(central.score * 100);
        return `This looks like a ${central.label} ${central.zone}, ${central.proximity}, with ${confidence} percent confidence.`;
      }

      if (mode === "hazards") {
        const hazards = detections.filter(
          (d) => d.isHazard || d.isApproaching || d.proximity === "very close" || (d.isObstacle && d.shortZone === "center")
        );
        if (hazards.length === 0) {
          return "No immediate hazards or close obstacles detected in your path.";
        }
        const topHazards = hazards.slice(0, 3).map((d) => this._formatMonitoringPhrase(d));
        return topHazards.join(" ");
      }

      if (mode === "what_see") {
        const summary = this._summarizeCountsAndZones(detections.slice(0, 5));
        return `I see ${summary}.`;
      }

      // Full "Describe my surroundings"
      const centerClear = !detections.some(
        (d) => d.shortZone === "center" && d.proximity !== "further away"
      );
      const pathSentence = centerClear
        ? "The path directly ahead looks mostly clear."
        : "Watch your step ahead.";

      const byZone = {
        left: detections.filter((d) => d.shortZone === "left").slice(0, 2),
        center: detections.filter((d) => d.shortZone === "center").slice(0, 2),
        right: detections.filter((d) => d.shortZone === "right").slice(0, 2),
      };

      const parts = [pathSentence];
      if (byZone.center.length > 0) {
        parts.push(`Directly in front of you: ${this._joinLabels(byZone.center)}.`);
      }
      if (byZone.left.length > 0) {
        parts.push(`On your left: ${this._joinLabels(byZone.left)}.`);
      }
      if (byZone.right.length > 0) {
        parts.push(`On your right: ${this._joinLabels(byZone.right)}.`);
      }

      return parts.join(" ");
    }

    _joinLabels(items) {
      return items
        .map((d) => `${d.proximity === "very close" ? "a close " : "a "}${d.label}`)
        .join(" and ");
    }

    _summarizeCountsAndZones(items) {
      return items.map((d) => `a ${d.label} ${d.zone}`).join(", ");
    }
  }

  VisionMate.VisionEngine = VisionEngine;
})(window);
