import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getMediaPreview, useUploadAsset, type MediaAsset } from "@/hooks/use-media";
import {
  FRAME_COVER_PLATFORMS,
  IMAGE_COVER_PLATFORMS,
  type VideoCover,
} from "@/lib/post-video-cover";

const COVER_SAMPLES = [0, 0.25, 0.5, 0.75, 1];
const IMAGE_LIMIT = 10 * 1024 * 1024;

function CoverFilmstrip({
  src,
  duration,
  offset,
  onSeek,
}: {
  src: string;
  duration: number;
  offset: number;
  onSeek: (time: number) => void;
}) {
  const canvases = useRef<(HTMLCanvasElement | null)[]>([]);
  const sample = useRef(0);

  function drawSample(video: HTMLVideoElement) {
    const index = sample.current;
    if (index >= COVER_SAMPLES.length || video.readyState < 2) return;
    const canvas = canvases.current[index];
    if (!canvas || !video.videoWidth || !video.videoHeight) return;
    const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
    const width = video.videoWidth * scale;
    const height = video.videoHeight * scale;
    canvas
      .getContext("2d")
      ?.drawImage(video, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
    sample.current++;
    if (sample.current < COVER_SAMPLES.length) {
      video.currentTime = (duration * COVER_SAMPLES[sample.current]) / 1000;
    }
  }

  const nearest = Math.round((offset * (COVER_SAMPLES.length - 1)) / duration);
  return (
    <div className="grid grid-cols-5 gap-1" aria-label="Video filmstrip">
      <video
        src={src}
        className="absolute size-px opacity-0"
        aria-hidden="true"
        muted
        playsInline
        preload="auto"
        onLoadedData={(event) => {
          if (!sample.current) drawSample(event.currentTarget);
        }}
        onSeeked={(event) => drawSample(event.currentTarget)}
      />
      {COVER_SAMPLES.map((fraction, index) => {
        const ms = Math.round(duration * fraction);
        return (
          <button
            type="button"
            key={fraction}
            aria-pressed={nearest === index}
            onClick={() => onSeek(ms)}
            className="min-h-11 overflow-hidden rounded border border-border text-xs hover:bg-elevated aria-pressed:border-primary"
          >
            <canvas
              ref={(element) => {
                canvases.current[index] = element;
              }}
              width={128}
              height={72}
              className="block aspect-video w-full"
            />
            <span>{(ms / 1000).toFixed(1)} s</span>
          </button>
        );
      })}
    </div>
  );
}

export function VideoCoverChooser({
  asset,
  locked,
  cover,
  onChange,
}: {
  asset: MediaAsset;
  locked: boolean;
  cover: VideoCover | null;
  onChange: (cover: VideoCover | null) => void;
}) {
  const [mode, setMode] = useState<"frame" | "image" | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [duration, setDuration] = useState(0);
  const [offset, setOffset] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [imageUrl, setImageUrl] = useState<string>();
  const [cropX, setCropX] = useState(50);
  const [cropY, setCropY] = useState(50);
  const [imageReady, setImageReady] = useState(false);
  const [savingImage, setSavingImage] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const upload = useUploadAsset(asset.workspace_id);

  useEffect(() => {
    if (mode !== "frame") return;
    let current = true;
    void getMediaPreview(asset, 600)
      .then((result) => {
        if (!current) return;
        if (!result.url || result.kind === "image") setFailed(true);
        else setPreview(result.url);
      })
      .catch(() => {
        if (current) setFailed(true);
      });
    return () => {
      current = false;
    };
  }, [asset, mode]);

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function close() {
    setMode(null);
    setFile(null);
    setImageUrl(undefined);
    setImageReady(false);
  }

  function seek(ms: number) {
    if (!video.current) return;
    setOffset(ms);
    video.current.currentTime = ms / 1000;
  }

  async function useImage() {
    const source = image.current;
    if (!source || savingImage) return;
    setSavingImage(true);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 1080;
      canvas.height = 1920;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Cover export is unavailable in this browser.");
      const scale = Math.max(
        canvas.width / source.naturalWidth,
        canvas.height / source.naturalHeight,
      );
      const width = source.naturalWidth * scale;
      const height = source.naturalHeight * scale;
      context.drawImage(
        source,
        ((canvas.width - width) * cropX) / 100,
        ((canvas.height - height) * cropY) / 100,
        width,
        height,
      );
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.92),
      );
      if (!blob) throw new Error("The cover couldn’t be prepared.");
      const saved = await upload.mutateAsync({
        file: new File([blob], "video-cover.jpg", { type: "image/jpeg" }),
        folderId: null,
        tags: ["post-video-cover"],
      });
      onChange({ type: "image", videoId: asset.id, assetId: saved.id });
      close();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The cover couldn’t be uploaded.");
    } finally {
      setSavingImage(false);
    }
  }

  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={locked}
          onClick={() => {
            setFailed(false);
            setDuration(0);
            setOffset(cover?.type === "frame" ? cover.offsetMs : 0);
            setMode("frame");
          }}
        >
          Choose frame
        </Button>
        <Button type="button" variant="outline" disabled={locked} onClick={() => setMode("image")}>
          Upload cover
        </Button>
        {cover && (
          <Button type="button" variant="ghost" disabled={locked} onClick={() => onChange(null)}>
            Remove cover
          </Button>
        )}
      </div>
      {cover && (
        <p className="text-xs text-muted-foreground">
          {cover.type === "frame"
            ? `Selected frame at ${(cover.offsetMs / 1000).toFixed(3)} s`
            : "Custom cover attached"}
        </p>
      )}
      <Dialog
        open={mode !== null}
        onOpenChange={(open) => {
          if (!open && !savingImage) close();
        }}
      >
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {mode === "frame" ? "Choose a video frame" : "Upload a video cover"}
            </DialogTitle>
            <DialogDescription>
              {mode === "frame"
                ? `Frame selection applies to ${FRAME_COVER_PLATFORMS.join(", ")} Reels.`
                : `Custom covers apply to eligible posts on ${IMAGE_COVER_PLATFORMS.join(", ")}. The preview shows the 9:16 crop.`}
            </DialogDescription>
          </DialogHeader>
          {mode === "frame" ? (
            <>
              {failed ? (
                <p role="alert" className="text-sm">
                  The video preview couldn’t load.
                </p>
              ) : preview ? (
                <video
                  ref={video}
                  src={preview}
                  playsInline
                  muted
                  preload="auto"
                  aria-label="Video frame preview"
                  className="max-h-[33dvh] w-full rounded-lg bg-black"
                  onLoadedMetadata={(event) => {
                    const ms = Math.max(0, Math.floor(event.currentTarget.duration * 1000) - 1);
                    if (!Number.isFinite(ms)) {
                      setFailed(true);
                      return;
                    }
                    setDuration(ms);
                    seek(Math.min(offset, ms));
                  }}
                  onError={() => setFailed(true)}
                />
              ) : (
                <p role="status" className="text-sm">
                  Loading video…
                </p>
              )}
              {duration > 0 && !failed && (
                <>
                  {preview && (
                    <CoverFilmstrip
                      key={preview}
                      src={preview}
                      duration={duration}
                      offset={offset}
                      onSeek={seek}
                    />
                  )}
                  <label className="block text-sm">
                    Frame time {(offset / 1000).toFixed(3)} s
                    <input
                      type="range"
                      min={0}
                      max={duration}
                      step={1}
                      value={offset}
                      onChange={(event) => seek(event.target.valueAsNumber)}
                      className="block w-full accent-primary"
                    />
                  </label>
                  <Button
                    type="button"
                    onClick={() => {
                      onChange({ type: "frame", videoId: asset.id, offsetMs: offset });
                      close();
                    }}
                  >
                    Use this frame
                  </Button>
                </>
              )}
            </>
          ) : mode === "image" ? (
            <>
              <input
                aria-label="Choose cover image"
                type="file"
                accept="image/jpeg,image/png"
                onChange={(event) => {
                  const selected = event.target.files?.[0];
                  if (!selected) return;
                  if (
                    !["image/jpeg", "image/png"].includes(selected.type) ||
                    selected.size > IMAGE_LIMIT
                  ) {
                    toast.error("Choose a JPG or PNG under 10 MB.");
                    return;
                  }
                  setImageReady(false);
                  setCropX(50);
                  setCropY(50);
                  setFile(selected);
                }}
              />
              {imageUrl && (
                <>
                  <img
                    ref={image}
                    src={imageUrl}
                    alt="Cropped cover preview"
                    className="mx-auto h-[35dvh] w-[19.6875dvh] max-w-full rounded-lg object-cover"
                    style={{ objectPosition: `${cropX}% ${cropY}%` }}
                    onLoad={() => setImageReady(true)}
                    onError={() => toast.error("The image couldn’t be opened.")}
                  />
                  <label className="block text-sm">
                    Crop left or right
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={cropX}
                      onChange={(event) => setCropX(event.target.valueAsNumber)}
                      className="block w-full accent-primary"
                    />
                  </label>
                  <label className="block text-sm">
                    Crop up or down
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={cropY}
                      onChange={(event) => setCropY(event.target.valueAsNumber)}
                      className="block w-full accent-primary"
                    />
                  </label>
                </>
              )}
              <Button
                type="button"
                disabled={!imageReady || savingImage}
                onClick={() => void useImage()}
              >
                {savingImage ? "Uploading…" : "Use cropped cover"}
              </Button>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
