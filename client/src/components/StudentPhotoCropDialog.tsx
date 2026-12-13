import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { ZoomIn, ZoomOut, Save, X } from "lucide-react";

type CropShape = "circle" | "square" | "star" | "diamond";
type Props = { imageUrl: string; initialShape: CropShape; studentName: string; onStudentNameChange: (value: string) => void; onCancel: () => void; onSave: (blob: Blob, shape: CropShape) => void | Promise<void> };

const SIZE = 500;
const SHAPES: CropShape[] = ["circle", "square", "star", "diamond"];
function traceShape(ctx: CanvasRenderingContext2D, shape: CropShape, size: number) {
  const c = size / 2;
  ctx.beginPath();
  if (shape === "circle") ctx.arc(c, c, c, 0, Math.PI * 2);
  else if (shape === "square") ctx.rect(0, 0, size, size);
  else if (shape === "diamond") { ctx.moveTo(c, 0); ctx.lineTo(size, c); ctx.lineTo(c, size); ctx.lineTo(0, c); ctx.closePath(); }
  else {
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? c : c * 0.43;
      const a = -Math.PI / 2 + i * Math.PI / 5;
      const x = c + Math.cos(a) * r, y = c + Math.sin(a) * r;
      if (!i) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
}

export default function StudentPhotoCropDialog({ imageUrl, initialShape, studentName, onStudentNameChange, onCancel, onSave }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const [shape, setShape] = useState<CropShape>(initialShape);
  const [zoom, setZoom] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [imageReady, setImageReady] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const img = new Image();
    img.onload = () => { imageRef.current = img; setImageReady(true); };
    img.src = imageUrl;
    return () => { imageRef.current = null; };
  }, [imageUrl]);

  const draw = useCallback(() => {
    const image = imageRef.current, canvas = canvasRef.current, preview = previewRef.current;
    if (!image || !canvas || !preview) return;
    canvas.width = SIZE; canvas.height = SIZE;
    const ctx = canvas.getContext("2d"), pctx = preview.getContext("2d");
    if (!ctx || !pctx) return;
    const scale = Math.max(SIZE / image.width, SIZE / image.height) * zoom;
    const w = image.width * scale, h = image.height * scale;
    const maxX = Math.max(0, (w - SIZE) / 2), maxY = Math.max(0, (h - SIZE) / 2);
    const x = Math.max(-maxX, Math.min(maxX, position.x));
    const y = Math.max(-maxY, Math.min(maxY, position.y));
    const dx = (SIZE - w) / 2 + x, dy = (SIZE - h) / 2 + y;
    ctx.fillStyle = "#111827"; ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.save(); traceShape(ctx, shape, SIZE); ctx.clip(); ctx.drawImage(image, dx, dy, w, h); ctx.restore();
    ctx.save(); ctx.fillStyle = "rgba(0,0,0,.58)"; ctx.fillRect(0, 0, SIZE, SIZE); ctx.globalCompositeOperation = "destination-out"; traceShape(ctx, shape, SIZE); ctx.fill(); ctx.restore();
    ctx.save(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 3; traceShape(ctx, shape, SIZE); ctx.stroke(); ctx.restore();
    preview.width = 120; preview.height = 120;
    pctx.clearRect(0, 0, 120, 120); pctx.save(); traceShape(pctx, shape, 120); pctx.clip();
    pctx.drawImage(image, dx, dy, w, h, 0, 0, 120, 120); pctx.restore();
    pctx.strokeStyle = "#fff"; pctx.lineWidth = 2; traceShape(pctx, shape, 120); pctx.stroke();
  }, [shape, zoom, position]);

  useEffect(() => { draw(); }, [draw, imageReady]);

  const minZoom = imageRef.current ? Math.max(SIZE / imageRef.current.width, SIZE / imageRef.current.height) / Math.max(SIZE / imageRef.current.width, SIZE / imageRef.current.height) : 1;
  const changeZoom = (value: number[]) => { setZoom(Math.max(1, Math.min(4, value[0]))); setPosition({ x: 0, y: 0 }); };
  const pointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => { e.currentTarget.setPointerCapture(e.pointerId); dragRef.current = { x: e.clientX, y: e.clientY, px: position.x, py: position.y }; };
  const pointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current || !imageRef.current) return;
    const image = imageRef.current, scale = Math.max(SIZE / image.width, SIZE / image.height) * zoom;
    const maxX = Math.max(0, (image.width * scale - SIZE) / 2), maxY = Math.max(0, (image.height * scale - SIZE) / 2);
    setPosition({ x: Math.max(-maxX, Math.min(maxX, dragRef.current.px + e.clientX - dragRef.current.x)), y: Math.max(-maxY, Math.min(maxY, dragRef.current.py + e.clientY - dragRef.current.y)) });
  };
  const pointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => { dragRef.current = null; if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); };

  const save = async () => {
    const image = imageRef.current; if (!image) return;
    setSaving(true);
    try {
      const output = document.createElement("canvas"); output.width = 1200; output.height = 1200;
      const ctx = output.getContext("2d"); if (!ctx) throw new Error("Could not create crop");
      const scale = Math.max(SIZE / image.width, SIZE / image.height) * zoom;
      const w = image.width * scale, h = image.height * scale;
      const dx = (SIZE - w) / 2 + position.x, dy = (SIZE - h) / 2 + position.y;
      ctx.save(); traceShape(ctx, shape, 1200); ctx.clip();
      ctx.drawImage(image, dx * 2.4, dy * 2.4, w * 2.4, h * 2.4); ctx.restore();
      const blob = await new Promise<Blob>((resolve, reject) => output.toBlob(b => b ? resolve(b) : reject(new Error("Could not export crop")), "image/png"));
      await onSave(blob, shape);
    } finally { setSaving(false); }
  };

  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4" onMouseDown={e => { if (e.target === e.currentTarget) onCancel(); }}>
    <div role="dialog" aria-modal="true" aria-labelledby="student-crop-title" className="max-h-[94vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-gray-700 bg-gray-900 p-6 text-white shadow-2xl">
      <div className="text-center sm:text-left"><h2 id="student-crop-title" className="text-lg font-semibold">Crop Student Image</h2><p className="mt-1 text-sm text-gray-300">Drag to position your image, adjust the zoom, and choose the shape for this student slot.</p></div>
      <div className="mt-4 space-y-4">
        <div className="flex flex-wrap items-start gap-4"><div className="min-w-0 flex-1"><div className="flex min-h-[300px] items-center justify-center overflow-hidden rounded-lg border border-gray-600 bg-gray-800 sm:min-h-[400px]"><canvas ref={canvasRef} onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp} onPointerCancel={pointerUp} className="max-h-[400px] max-w-full cursor-move touch-none select-none" style={{ touchAction: "none", width: "min(100%, 400px)", height: "auto" }} /></div></div><div className="flex flex-col items-center gap-2"><p className="text-sm text-gray-400">Preview</p><div className="overflow-hidden rounded-lg border border-gray-600 bg-gray-800"><canvas ref={previewRef} className="block" /></div></div></div>
        <div className="space-y-2"><p className="text-sm font-medium text-gray-200">Crop shape</p><div className="grid grid-cols-4 gap-2">{SHAPES.map(s => <button key={s} type="button" onClick={() => setShape(s)} className={`rounded-md border px-2 py-2 text-sm capitalize ${shape === s ? "border-blue-400 bg-blue-600/30 text-white" : "border-gray-600 bg-white/5 text-gray-300 hover:bg-white/10"}`}>{s}</button>)}</div></div>
        <div className="space-y-2"><div className="flex items-center gap-3"><Button onClick={() => changeZoom([Math.max(1, zoom - .2)])} disabled={zoom <= 1} variant="outline" size="icon" className="h-9 w-9 border-white/20 bg-white/10 text-white"><ZoomOut className="h-4 w-4" /></Button><Slider value={[zoom]} onValueChange={changeZoom} min={1} max={4} step={.1} className="flex-1 [&_[role=slider]]:border-white [&_[role=slider]]:bg-white" /><Button onClick={() => changeZoom([Math.min(4, zoom + .2)])} disabled={zoom >= 4} variant="outline" size="icon" className="h-9 w-9 border-white/20 bg-white/10 text-white"><ZoomIn className="h-4 w-4" /></Button></div><p className="text-center text-xs text-gray-400">Drag to reposition • Zoom out to fit more • Zoom in for details • The selected shape will be saved with a transparent background.</p></div>
        <label className="block text-sm text-gray-300">Student name<input value={studentName} onChange={e => onStudentNameChange(e.target.value)} placeholder="Enter student name" className="mt-1 w-full rounded-lg border border-white/15 bg-slate-800 px-3 py-2 text-sm text-white" /></label>
        <div className="flex justify-end gap-2"><Button onClick={onCancel} variant="outline" className="border-white/20 bg-white/10 text-white"><X className="mr-2 h-4 w-4" />Cancel</Button><Button onClick={save} disabled={!imageReady || saving || !studentName.trim()} className="bg-blue-600 text-white hover:bg-blue-700"><Save className="mr-2 h-4 w-4" />{saving ? "Saving..." : "Crop & insert"}</Button></div>
      </div>
    </div>
  </div>;
}
