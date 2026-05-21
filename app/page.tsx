"use client";

import React, { useEffect, useRef, useState } from "react";
import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision"; 
import { initAudio, updateChord, silenceAudioImmediate } from "./audio";

export default function Home() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handLandmarkerRef = useRef<HandLandmarker | null>(null);

  const [isReady, setIsReady] = useState(false);
  const [instrument, setInstrument] = useState("piano");
  const instrumentRef = useRef("piano");

  const activeRootRef = useRef<number>(-1);
  const activeModRef = useRef<number>(-1);

  const hasInitializedRef = useRef(false);

  const handleInstrumentChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newInstrument = e.target.value;
    setInstrument(newInstrument);
    instrumentRef.current = newInstrument; 
  };

  const initMediaPipe = async () => {
    const vision = await FilesetResolver.forVisionTasks(
      "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm"
    );
    const landmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: `https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`,
        delegate: "GPU", // GPU is fine here now that resolution is constrained
      },
      runningMode: "VIDEO",
      numHands: 2, 
    });
    handLandmarkerRef.current = landmarker;
  };

  const startCamera = async () => {
    try {
      // OPTIMIZATION 1: Drastically reduce camera resolution to prevent GPU thermal throttling. 
      // MediaPipe downsizes internally anyway, so sending it 1080p is pure waste.
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { 
          width: { ideal: 640 }, 
          height: { ideal: 480 },
          frameRate: { ideal: 30 }
        } 
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (error) {
      console.error("Camera error:", error);
    }
  };

  useEffect(() => {
    if (hasInitializedRef.current) return;
    hasInitializedRef.current = true;

    const initializeApp = async () => {
      try {
        await initMediaPipe();
        await startCamera();
        setIsReady(true);
      } catch (error) {
        console.error("Initialization sequence encountered an error:", error);
      }
    };

    initializeApp();
  }, []);

  const getHoveredSliceIndex = (x: number, y: number, cx: number, cy: number, radius: number, slices: number) => {
    const dx = x - cx;
    const dy = y - cy;
    const distance = Math.sqrt(dx * dx + dy * dy);
    
    if (distance < 40) return -2;
    if (distance > radius) return -1;

    let angle = Math.atan2(dy, dx);
    if (angle < 0) angle += 2 * Math.PI;

    const sliceAngle = (2 * Math.PI) / slices;
    return Math.floor(angle / sliceAngle);
  };

  useEffect(() => {
    if (!isReady) return;

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    let lastVideoTime = -1;
    let animationId: number;
    
    // OPTIMIZATION 2: Cache the landmarks outside the loop. 
    // This allows the 60fps canvas to keep drawing the hand even if the 30fps AI skips a frame.
    let cachedLandmarks: any[] = [];

    const renderLoop = () => {
      if (!ctx || !canvas) return;

      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const leftCenterX = canvas.width * 0.15;
      const leftCenterY = canvas.height / 1.4;
      const rightCenterX = canvas.width * 0.85;
      const rightCenterY = canvas.height / 1.4;
      const radius = 220;

      let hoveredRoot = -1; 
      let hoveredMod = -1;

      if (videoRef.current && videoRef.current.readyState >= 2 && handLandmarkerRef.current) {
        const videoTime = videoRef.current.currentTime;
        // Only run the heavy AI calculation when a new video frame actually arrives
        if (videoTime !== lastVideoTime) {
          lastVideoTime = videoTime;
          const results = handLandmarkerRef.current.detectForVideo(videoRef.current, performance.now());
          
          if (results.landmarks) {
            cachedLandmarks = results.landmarks; // Update our fast-cache
          } else {
            cachedLandmarks = [];
          }
        }
      }

      // Draw hands using the cached array so it renders smoothly at 60fps
      for (const landmarks of cachedLandmarks) {
        for (let i = 0; i < landmarks.length; i++) {
          const x = (1 - landmarks[i].x) * canvas.width;
          const y = landmarks[i].y * canvas.height;
          ctx.beginPath();
          ctx.arc(x, y, 4, 0, 2 * Math.PI);
          ctx.fillStyle = "#00FF00"; 
          ctx.fill();
        }

        const indexTip = landmarks[8];
        const tipX = (1 - indexTip.x) * canvas.width; 
        const tipY = indexTip.y * canvas.height;

        ctx.beginPath();
        ctx.arc(tipX, tipY, 12, 0, 2 * Math.PI);
        ctx.fillStyle = "#FF00FF";
        ctx.fill();

        const leftSlice = getHoveredSliceIndex(tipX, tipY, leftCenterX, leftCenterY, radius, 7);
        if (leftSlice !== -1) hoveredRoot = leftSlice;

        const rightSlice = getHoveredSliceIndex(tipX, tipY, rightCenterX, rightCenterY, radius, 8);
        if (rightSlice !== -1) hoveredMod = rightSlice;
      }

      if (hoveredRoot !== activeRootRef.current || hoveredMod !== activeModRef.current) {
        const roots = ["C4", "D4", "E4", "F4", "G4", "A4", "B4"]; 
        const mods = ["Maj", "Min", "7th", "Maj7", "Min7", "sus4", "dim", "aug"];

        if (hoveredRoot === -2 || hoveredMod === -2) {
          silenceAudioImmediate();
          updateChord(null, null, instrumentRef.current);
        } else {
          const selectedRoot = hoveredRoot >= 0 ? roots[hoveredRoot] : null;
          const selectedMod = hoveredMod >= 0 ? mods[hoveredMod] : null;

          updateChord(selectedRoot, selectedMod, instrumentRef.current);
        }

        activeRootRef.current = hoveredRoot;
        activeModRef.current = hoveredMod;
      }

      // --- DRAW LEFT WHEEL ---
      const leftSliceAngle = (2 * Math.PI) / 7;
      for (let i = 0; i < 7; i++) {
        const startAngle = i * leftSliceAngle;
        const endAngle = (i + 1) * leftSliceAngle;
        
        ctx.beginPath();
        ctx.moveTo(leftCenterX, leftCenterY);
        ctx.arc(leftCenterX, leftCenterY, radius, startAngle, endAngle);
        ctx.closePath();
        ctx.fillStyle = i === activeRootRef.current ? "rgba(255, 0, 255, 0.6)" : "rgba(128, 128, 128, 0.5)";
        ctx.fill();
        ctx.strokeStyle = "white";
        ctx.lineWidth = 2;
        ctx.stroke();

        const chordLabels = ["C", "D", "E", "F", "G", "A", "B"];
        const middleAngle = (startAngle + endAngle) / 2;
        ctx.fillStyle = "white";
        ctx.font = "bold 20px Arial";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(chordLabels[i], leftCenterX + Math.cos(middleAngle) * 140, leftCenterY + Math.sin(middleAngle) * 140);
      }
      
      // Draw Left Deadzone
      ctx.beginPath();
      ctx.arc(leftCenterX, leftCenterY, 40, 0, 2 * Math.PI);
      ctx.fillStyle = "black";
      ctx.fill();
      ctx.strokeStyle = "white";
      ctx.stroke();

      ctx.fillStyle = "white";
      ctx.font = "bold 20px Arial";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("Off", leftCenterX, leftCenterY);

      // --- DRAW RIGHT WHEEL ---
      const rightSliceAngle = (2 * Math.PI) / 8;
      for (let i = 0; i < 8; i++) {
        const startAngle = i * rightSliceAngle;
        const endAngle = (i + 1) * rightSliceAngle;
        
        ctx.beginPath();
        ctx.moveTo(rightCenterX, rightCenterY);
        ctx.arc(rightCenterX, rightCenterY, radius, startAngle, endAngle);
        ctx.closePath();
        ctx.fillStyle = i === activeModRef.current ? "rgba(0, 255, 255, 0.6)" : "rgba(128, 128, 128, 0.5)";
        ctx.fill();
        ctx.strokeStyle = "white";
        ctx.lineWidth = 2;
        ctx.stroke();

        const chordLabels = ["Maj", "Min", "7th", "Maj7", "Min7","sus4","dim","aug"];
        const middleAngle = (startAngle + endAngle) / 2;
        ctx.fillStyle = "white";
        ctx.font = "bold 20px Arial";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(chordLabels[i], rightCenterX + Math.cos(middleAngle) * 140, rightCenterY + Math.sin(middleAngle) * 140);
      }

      // Draw Right Deadzone
      ctx.beginPath();
      ctx.arc(rightCenterX, rightCenterY, 40, 0, 2 * Math.PI);
      ctx.fillStyle = "black";
      ctx.fill();
      ctx.strokeStyle = "white";
      ctx.stroke();

      ctx.fillStyle = "white";
      ctx.font = "bold 20px Arial";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("Quality", rightCenterX, rightCenterY);

      animationId = requestAnimationFrame(renderLoop);
    };

    renderLoop();
    return () => cancelAnimationFrame(animationId);
  }, [isReady]);

  return (
    <main onClick={initAudio} className="relative flex min-h-screen items-center justify-center bg-black overflow-hidden cursor-pointer">
        <div className="absolute top-6 right-6 z-50">
          <select 
            value={instrument}
            onChange={handleInstrumentChange}
            className="px-4 py-2 bg-gray-900 text-white border-2 border-gray-600 rounded-lg text-xl font-bold cursor-pointer outline-none focus:border-blue-500 transition-colors"
          >
            <option value="piano">Grand Piano</option>
            <option value="synth">80s Synth</option>
            <option value="pluck">FM Pluck</option>
          </select>
        </div>
      <video ref={videoRef} autoPlay playsInline muted style={{ transform: "scaleX(-1)" }} className="absolute top-0 left-0 w-full h-full object-cover z-0" />
      <canvas ref={canvasRef} className="absolute top-0 left-0 w-full h-full object-cover z-10 pointer-events-none" />
    </main>
  );
}