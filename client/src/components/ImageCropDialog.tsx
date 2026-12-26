import { useState, useRef, useEffect, useCallback } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';

interface ImageCropDialogProps {
  isOpen: boolean;
  onClose: () => void;
  imageFile: File | null;
  onSave: (croppedBlob: Blob) => void;
  aspectRatio?: number; // Width / height ratio (e.g., 3 / 4 for portrait). If undefined, uses circular crop
  minWidth?: number; // Minimum width for output image
  minHeight?: number; // Minimum height for output image
  cropLabel?: string; // Custom label for the crop purpose
  saveButtonText?: string;
  closeOnSave?: boolean;
  allowFullImage?: boolean;
}

const CROP_SIZE = 300; // Fixed crop size in pixels for circular
const MIN_IMAGE_SIZE = 200; // Minimum image dimension required

export default function ImageCropDialog({
  isOpen,
  onClose,
  imageFile,
  onSave,
  aspectRatio,
  minWidth,
  minHeight,
  cropLabel,
  saveButtonText,
  closeOnSave = true,
  allowFullImage = false,
}: ImageCropDialogProps) {
  // Determine if this is a rectangular or circular crop
  const isRectangular = aspectRatio !== undefined;
  const cropTypeLabel = cropLabel || (isRectangular ? 'banner' : 'logo');
  const cropWidth = isRectangular ? 450 : CROP_SIZE; // Fixed width; height is derived from the requested ratio
  const cropHeight = isRectangular ? cropWidth / aspectRatio : CROP_SIZE;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  // Load image when file changes
  useEffect(() => {
    if (!imageFile) return;

    const img = new Image();
    img.onload = () => {
      // Check if image is too small
      if (img.width < MIN_IMAGE_SIZE || img.height < MIN_IMAGE_SIZE) {
        setError(`Image is too small. Minimum size is ${MIN_IMAGE_SIZE}x${MIN_IMAGE_SIZE} pixels.`);
        setImage(null);
        return;
      }

      setError(null);
      setImage(img);
      
      // Calculate the fitted image dimensions independently from the crop viewport.
      // The canvas must be large enough for both. This is important for portrait
      // images: a 231px-wide image still needs to display a 450px-wide square crop.
      const maxSize = 500;
      const baseScale = Math.min(maxSize / img.width, maxSize / img.height);
      const imageWidth = img.width * baseScale;
      const imageHeight = img.height * baseScale;
      const canvasWidth = Math.max(imageWidth, cropWidth);
      const canvasHeight = Math.max(imageHeight, cropHeight);
      
      // Allow zooming out until the entire original image fits inside the fixed crop frame.
      // The crop frame stays unchanged; any uncovered area remains the crop background.
      const minZoomCalc = allowFullImage
        ? Math.min(cropWidth / imageWidth, cropHeight / imageHeight)
        : Math.max(cropWidth / canvasWidth, cropHeight / canvasHeight);
      
      // Max zoom for detail viewing
      const maxZoomCalc = 4;
      
      // Start at the minimum usable zoom so the subject is not unexpectedly
      // enlarged and cropped on first load. Users can zoom in deliberately.
      const initialZoom = minZoomCalc;
      
      setZoom(initialZoom);
      setPosition({ x: 0, y: 0 });
    };
    
    img.onerror = () => {
      setError('Failed to load image. Please try a different image.');
      setImage(null);
    };

    const url = URL.createObjectURL(imageFile);
    img.src = url;

    return () => URL.revokeObjectURL(url);
  }, [imageFile]);

  // Draw the image with crop overlay
  const drawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const previewCanvas = previewCanvasRef.current;
    if (!canvas || !previewCanvas || !image) return;

    const ctx = canvas.getContext('2d');
    const previewCtx = previewCanvas.getContext('2d');
    if (!ctx || !previewCtx) return;

    // Fit the image into a 500px bounding box, then make sure the canvas also
    // contains the complete crop viewport. Without this, a portrait image can
    // make the square crop wider than the canvas itself.
    const maxSize = 500;
    const scale = Math.min(maxSize / image.width, maxSize / image.height);
    const imageWidth = image.width * scale;
    const imageHeight = image.height * scale;
    const canvasWidth = Math.max(imageWidth, cropWidth);
    const canvasHeight = Math.max(imageHeight, cropHeight);

    canvas.width = canvasWidth;
    canvas.height = canvasHeight;

    // Clear canvas
    ctx.clearRect(0, 0, canvasWidth, canvasHeight);

    // Scale the image itself with zoom. The canvas may be wider than the
    // fitted image to contain the crop viewport, so using canvas dimensions
    // here would distort portrait and landscape images.
    const imgWidth = imageWidth * zoom;
    const imgHeight = imageHeight * zoom;

    // Crop is always centered on canvas
    const cropX = (canvasWidth - cropWidth) / 2;
    const cropY = (canvasHeight - cropHeight) / 2;
    const cropCenterX = cropX + cropWidth / 2;
    const cropCenterY = cropY + cropHeight / 2;
    
    // Constrain position using symmetric bounds relative to crop center
    const maxOffsetX = Math.max(0, (imgWidth - cropWidth) / 2);
    const maxOffsetY = Math.max(0, (imgHeight - cropHeight) / 2);
    
    const constrainedX = Math.max(-maxOffsetX, Math.min(maxOffsetX, position.x));
    const constrainedY = Math.max(-maxOffsetY, Math.min(maxOffsetY, position.y));

    // Draw image centered on crop, offset by position
    const imgX = cropCenterX - (imgWidth / 2) + constrainedX;
    const imgY = cropCenterY - (imgHeight / 2) + constrainedY;
    ctx.drawImage(image, imgX, imgY, imgWidth, imgHeight);

    // Draw dark overlay
    ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    if (isRectangular) {
      // Clear crop area (make it transparent) - RECTANGULAR
      ctx.clearRect(cropX, cropY, cropWidth, cropHeight);
      
      // Redraw image in rectangular crop area only
      ctx.save();
      ctx.beginPath();
      ctx.rect(cropX, cropY, cropWidth, cropHeight);
      ctx.clip();
      ctx.drawImage(image, imgX, imgY, imgWidth, imgHeight);
      ctx.restore();

      // Draw rectangular crop border
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.strokeRect(cropX, cropY, cropWidth, cropHeight);

      // Draw corner indicators for rectangular crop
      ctx.fillStyle = '#ffffff';
      const cornerSize = 15;
      const cornerOffset = 5;
      
      // Top-left
      ctx.fillRect(cropX - 1, cropY - 1, cornerSize, 2);
      ctx.fillRect(cropX - 1, cropY - 1, 2, cornerSize);
      
      // Top-right
      ctx.fillRect(cropX + cropWidth - cornerSize + 1, cropY - 1, cornerSize, 2);
      ctx.fillRect(cropX + cropWidth - 1, cropY - 1, 2, cornerSize);
      
      // Bottom-left
      ctx.fillRect(cropX - 1, cropY + cropHeight - 1, cornerSize, 2);
      ctx.fillRect(cropX - 1, cropY + cropHeight - cornerSize + 1, 2, cornerSize);
      
      // Bottom-right
      ctx.fillRect(cropX + cropWidth - cornerSize + 1, cropY + cropHeight - 1, cornerSize, 2);
      ctx.fillRect(cropX + cropWidth - 1, cropY + cropHeight - cornerSize + 1, 2, cornerSize);
    } else {
      // Clear crop area (make it transparent) - CIRCULAR
      ctx.save();
      ctx.beginPath();
      const centerX = cropX + cropWidth / 2;
      const centerY = cropY + cropHeight / 2;
      const radius = cropWidth / 2;
      ctx.arc(centerX, centerY, radius, 0, 2 * Math.PI);
      ctx.clip();
      ctx.clearRect(cropX, cropY, cropWidth, cropHeight);
      
      // Redraw image in circular crop area only
      ctx.drawImage(image, imgX, imgY, imgWidth, imgHeight);
      ctx.restore();

      // Draw circular crop border
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(centerX, centerY, radius, 0, 2 * Math.PI);
      ctx.stroke();

      // Draw circular indicators (small dots around the circle)
      ctx.fillStyle = '#ffffff';
      const indicatorRadius = 3;
      const angles = [0, Math.PI/2, Math.PI, 3*Math.PI/2]; // Top, right, bottom, left
      
      angles.forEach(angle => {
        const dotX = centerX + Math.cos(angle) * (radius - 10);
        const dotY = centerY + Math.sin(angle) * (radius - 10);
        ctx.beginPath();
        ctx.arc(dotX, dotY, indicatorRadius, 0, 2 * Math.PI);
        ctx.fill();
      });
    }

    // Draw preview
    if (isRectangular) {
      // Rectangular preview maintaining aspect ratio
      const previewWidth = 150;
      const previewHeight = previewWidth / aspectRatio;
      previewCanvas.width = previewWidth;
      previewCanvas.height = previewHeight;
      previewCtx.clearRect(0, 0, previewWidth, previewHeight);
      
      // Draw cropped area to preview
      previewCtx.drawImage(
        canvas,
        cropX, cropY, cropWidth, cropHeight,
        0, 0, previewWidth, previewHeight
      );
      
      // Add border to preview
      previewCtx.strokeStyle = '#ffffff';
      previewCtx.lineWidth = 2;
      previewCtx.strokeRect(0, 0, previewWidth, previewHeight);
    } else {
      // Circular preview
      previewCanvas.width = 100;
      previewCanvas.height = 100;
      previewCtx.clearRect(0, 0, 100, 100);
      
      // Create circular clipping for preview
      previewCtx.save();
      previewCtx.beginPath();
      previewCtx.arc(50, 50, 50, 0, 2 * Math.PI);
      previewCtx.clip();
      
      // Draw cropped area to preview
      previewCtx.drawImage(
        canvas,
        cropX, cropY, cropWidth, cropHeight,
        0, 0, 100, 100
      );
      previewCtx.restore();
      
      // Add circular border to preview
      previewCtx.strokeStyle = '#ffffff';
      previewCtx.lineWidth = 2;
      previewCtx.beginPath();
      previewCtx.arc(50, 50, 49, 0, 2 * Math.PI);
      previewCtx.stroke();
    }
  }, [image, zoom, position]);

  useEffect(() => {
    drawCanvas();
  }, [drawCanvas]);

  // Calculate min and max zoom based on image size
  const minZoom = image 
    ? (() => {
        const maxSize = 500;
        const baseScale = Math.min(maxSize / image.width, maxSize / image.height);
        const imageWidth = image.width * baseScale;
        const imageHeight = image.height * baseScale;
        // Minimum zoom fits the entire image inside the fixed crop frame.
        return allowFullImage
          ? Math.min(cropWidth / imageWidth, cropHeight / imageHeight)
          : Math.max(cropWidth / imageWidth, cropHeight / imageHeight);
      })()
    : 1;
  
  const maxZoom = 4;

  // Handle pointer events for dragging. Pointer events work with mouse,
  // touch, and stylus input, while pointer capture keeps the gesture active
  // even when a finger moves outside the canvas.
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!image) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    setDragStart({ x: e.clientX - position.x, y: e.clientY - position.y });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDragging || !image) return;
    
    const newX = e.clientX - dragStart.x;
    const newY = e.clientY - dragStart.y;
    
    // Calculate max offsets based on current zoom
    const maxSize = 500;
    const baseScale = Math.min(maxSize / image.width, maxSize / image.height);
    const canvasWidth = image.width * baseScale;
    const canvasHeight = image.height * baseScale;
    const imgWidth = canvasWidth * zoom;
    const imgHeight = canvasHeight * zoom;
    
    const maxOffsetX = Math.max(0, (imgWidth - cropWidth) / 2);
    const maxOffsetY = Math.max(0, (imgHeight - cropHeight) / 2);
    
    // Clamp position
    const clampedX = Math.max(-maxOffsetX, Math.min(maxOffsetX, newX));
    const clampedY = Math.max(-maxOffsetY, Math.min(maxOffsetY, newY));
    
    setPosition({ x: clampedX, y: clampedY });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
  };

  // Handle zoom
  const handleZoomChange = (value: number[]) => {
    if (!image) return;
    
    const newZoom = value[0];
    
    // Recalculate position constraints with new zoom
    const maxSize = 500;
    const baseScale = Math.min(maxSize / image.width, maxSize / image.height);
    const canvasWidth = image.width * baseScale;
    const canvasHeight = image.height * baseScale;
    const imgWidth = canvasWidth * newZoom;
    const imgHeight = canvasHeight * newZoom;
    
    const maxOffsetX = Math.max(0, (imgWidth - cropWidth) / 2);
    const maxOffsetY = Math.max(0, (imgHeight - cropHeight) / 2);
    
    // Clamp current position to new bounds
    const clampedX = Math.max(-maxOffsetX, Math.min(maxOffsetX, position.x));
    const clampedY = Math.max(-maxOffsetY, Math.min(maxOffsetY, position.y));
    
    setZoom(newZoom);
    setPosition({ x: clampedX, y: clampedY });
  };

  const handleZoomIn = () => {
    if (!image) return;
    const newZoom = Math.min(zoom + 0.2, maxZoom);
    handleZoomChange([newZoom]);
  };

  const handleZoomOut = () => {
    if (!image) return;
    const newZoom = Math.max(zoom - 0.2, minZoom);
    handleZoomChange([newZoom]);
  };

  // Generate cropped blob
  const handleSave = async () => {
    if (!image || !canvasRef.current) return;

    setIsLoading(true);
    
    try {
      // Create a temporary canvas for the final crop
      const tempCanvas = document.createElement('canvas');
      const tempCtx = tempCanvas.getContext('2d');
      if (!tempCtx) return;

      // Set final crop size to high resolution
      // This crops at original resolution, not the scaled preview size
      const finalWidth = minWidth || (isRectangular ? 1200 : 1200);
      const finalHeight = minHeight || (isRectangular ? finalWidth / aspectRatio : 1200);
      tempCanvas.width = finalWidth;
      tempCanvas.height = finalHeight;

      // Match the exact image placement used by drawCanvas. The preview canvas
      // may be larger than the image to hold the fixed-ratio crop frame; using
      // canvasWidth/canvasHeight as the image dimensions here would stretch it.
      const baseScale = Math.min(500 / image.width, 500 / image.height);
      const imageWidth = image.width * baseScale;
      const imageHeight = image.height * baseScale;
      const canvasWidth = Math.max(imageWidth, cropWidth);
      const canvasHeight = Math.max(imageHeight, cropHeight);
      const imgWidth = imageWidth * zoom;
      const imgHeight = imageHeight * zoom;

      const cropX = (canvasWidth - cropWidth) / 2;
      const cropY = (canvasHeight - cropHeight) / 2;
      const cropCenterX = cropX + cropWidth / 2;
      const cropCenterY = cropY + cropHeight / 2;
      const imgX = cropCenterX - imgWidth / 2 + position.x;
      const imgY = cropCenterY - imgHeight / 2 + position.y;

      // Render the image into the fixed-ratio output frame using the same
      // proportional width/height as the preview. When "use full image" is
      // enabled, uncovered areas are letterboxed instead of stretching the
      // source image to fill the frame.
      if (isRectangular) {
        if (allowFullImage) {
          tempCtx.fillStyle = '#ffffff';
          tempCtx.fillRect(0, 0, finalWidth, finalHeight);
        }
        const outputScaleX = finalWidth / cropWidth;
        const outputScaleY = finalHeight / cropHeight;
        tempCtx.save();
        tempCtx.beginPath();
        tempCtx.rect(0, 0, finalWidth, finalHeight);
        tempCtx.clip();
        tempCtx.drawImage(
          image,
          (imgX - cropX) * outputScaleX,
          (imgY - cropY) * outputScaleY,
          imgWidth * outputScaleX,
          imgHeight * outputScaleY
        );
        tempCtx.restore();
      } else {
        // Circular output uses the same proportional placement before masking.
        const outputScaleX = finalWidth / cropWidth;
        const outputScaleY = finalHeight / cropHeight;
        tempCtx.save();
        tempCtx.beginPath();
        tempCtx.arc(finalWidth / 2, finalHeight / 2, finalWidth / 2, 0, 2 * Math.PI);
        tempCtx.clip();
        tempCtx.drawImage(
          image,
          (imgX - cropX) * outputScaleX,
          (imgY - cropY) * outputScaleY,
          imgWidth * outputScaleX,
          imgHeight * outputScaleY
        );
        tempCtx.restore();
      }

      if (isRectangular) {
        // Convert to blob as JPEG for rectangular memory images.
        tempCanvas.toBlob((blob) => {
          if (blob) {
            onSave(blob);
            if (closeOnSave) onClose();
          }
        }, 'image/jpeg', 0.95);
      } else {
        // Convert to blob as PNG to preserve the circular mask transparency.
        tempCanvas.toBlob((blob) => {
          if (blob) {
            onSave(blob);
            onClose();
          }
        }, 'image/png');
      }
      
    } catch (error) {
      console.error('Error creating crop:', error);
      setError('Failed to crop image. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="w-full max-w-xl gap-0 overflow-hidden rounded-2xl border border-white/15 bg-[#0b1d3c] p-0 text-white shadow-2xl [&>button]:hidden">
        <DialogHeader className="flex flex-row items-center justify-between space-y-0 border-b border-white/10 px-5 py-4 text-left">
          <DialogTitle className="text-base font-semibold leading-none text-white">Crop</DialogTitle>
          <DialogDescription className="sr-only">
            Drag the image to reposition it and use the zoom control to adjust the crop.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-0">
          {error ? (
            <div className="flex h-[min(62vh,420px)] w-full items-center justify-center bg-black/40 px-6 text-center">
              <p className="text-sm text-red-300">{error}</p>
            </div>
          ) : (
            <div className="relative flex h-[min(62vh,420px)] w-full items-center justify-center overflow-hidden bg-black/40">
              {image ? (
                <canvas
                  ref={canvasRef}
                  className="block max-h-full max-w-full cursor-move touch-none select-none"
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  style={{
                    maxWidth: '100%',
                    maxHeight: '100%',
                    width: 'auto',
                    height: 'auto',
                    touchAction: 'none',
                  }}
                />
              ) : (
                <div className="text-sm text-white/55">Loading image...</div>
              )}
            </div>
          )}

          <div className="space-y-3 p-5">
            {!error && image && (
              <label className="block space-y-2">
                <span className="text-xs text-white/65">Zoom</span>
                <input
                  type="range"
                  min={minZoom}
                  max={maxZoom}
                  step={0.05}
                  value={zoom}
                  onChange={(event) => handleZoomChange([Number(event.target.value)])}
                  className="w-full accent-blue-500"
                  data-testid="slider-zoom"
                />
              </label>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-white/15 px-4 py-2.5 text-xs font-medium text-white/70 hover:bg-white/5"
                data-testid="button-cancel-crop"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={!image || !!error || isLoading}
                className="rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
                data-testid={cropLabel ? "button-save-crop" : (isRectangular ? "button-save-banner" : "button-save-logo")}
              >
                {isLoading ? 'Saving...' : (saveButtonText || 'Ok')}
              </button>
            </div>
          </div>
          <canvas ref={previewCanvasRef} className="hidden" aria-hidden="true" />
        </div>
      </DialogContent>
    </Dialog>
  );
}
