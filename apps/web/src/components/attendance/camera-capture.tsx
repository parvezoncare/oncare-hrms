"use client";

import { useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const WIDTH = 480;

/**
 * Opens the front camera, lets the person take one photo and hands back a small JPEG data URL.
 * The video never leaves the browser; only the captured still is sent with the punch.
 */
export function CameraCapture({ title = "Take a selfie", onCapture, onClose }: { title?: string; onCapture: (dataUrl: string) => void; onClose: () => void }) {
  // The dialog's content is mounted a moment after this component, so the video element is tracked in state.
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let opened: MediaStream | null = null;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser cannot open the camera. Use a recent Chrome, Edge or Safari over https.");
        opened = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
        if (cancelled) opened.getTracks().forEach((t) => t.stop());
        else setStream(opened);
      } catch (e) {
        const denied = e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "SecurityError");
        if (!cancelled) setError(denied ? "Camera access is blocked. Allow it for this site in your browser settings, then try again." : e instanceof Error ? e.message : "Could not open the camera.");
      }
    })();
    return () => {
      cancelled = true;
      opened?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    if (!videoEl || !stream) return;
    videoEl.srcObject = stream;
    videoEl.play().then(() => setReady(true), () => setError("The camera could not start. Try again."));
  }, [videoEl, stream]);

  const video = { current: videoEl };
  function capture() {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = WIDTH;
    canvas.height = Math.round((v.videoHeight / v.videoWidth) * WIDTH);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    onCapture(canvas.toDataURL("image/jpeg", 0.7));
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Face the camera in good light. The photo is saved with this punch so HR can verify it.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {error ? (
            <p role="alert" className="rounded-lg bg-danger-soft p-3 text-[13px] text-danger">
              {error}
            </p>
          ) : (
            <video ref={setVideoEl} playsInline muted aria-label="Camera preview" className="aspect-[4/3] w-full -scale-x-100 rounded-lg bg-black object-cover" />
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={capture} disabled={!ready || !!error}>
            <Camera /> Take photo and punch
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
