import { useState, useRef, useEffect } from "react";
import { Search, ZoomIn, ZoomOut, RotateCcw } from "lucide-react";

interface EnhancedImageViewerProps {
  src: string | undefined;
  alt?: string;
  className?: string;
  onImageClick?: () => void;
  title?: string;
  eventDate?: string;
  category?: string;
  viewerMode?: boolean;
  enableZoomPan?: boolean;
  squarePreview?: boolean;
  fitToViewport?: boolean;
  zoomControlsPosition?: "overlay" | "side";
  fixedAspectRatio?: string;
  imageFit?: "cover" | "contain";
}

export default function EnhancedImageViewer({ 
  src, 
  alt = "Memory image",
  className = "", 
  onImageClick,
  title,
  eventDate,
  category,
  viewerMode = false,
  enableZoomPan = false,
  squarePreview = false,
  fitToViewport = false,
  zoomControlsPosition = "side",
  fixedAspectRatio,
  imageFit = "cover"
}: EnhancedImageViewerProps) {
  const [isVerticalImage, setIsVerticalImage] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<string>("1 / 1");
  const [isLoaded, setIsLoaded] = useState(false);
  
  // Zoom and pan state
  const [scale, setScale] = useState(1);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const imageContainerRef = useRef<HTMLDivElement>(null);

  // Helper function to get the correct image URL for memories
  const getMemoryImageUrl = (imageUrl: string | undefined): string => {
    if (!imageUrl) return '/placeholder-image.jpg';
    
    // Local memory images are served by the server at /uploads/memories.
    // Keep that route intact; Cloudinary URLs pass through unchanged.
    if (imageUrl.startsWith('/public/uploads/')) {
      return imageUrl.replace(/^\/public(?=\/uploads\/)/, '');
    }
    if (imageUrl.startsWith('/uploads/')) {
      return imageUrl;
    }
    // If it doesn't start with uploads, assume it's already a full URL
    return imageUrl;
  };

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    const ratio = `${img.naturalWidth} / ${img.naturalHeight}`;
    setAspectRatio(ratio);
    
    // Detect if this is a vertical image (portrait)
    const isVertical = img.naturalHeight > img.naturalWidth;
    setIsVerticalImage(isVertical);
    setIsLoaded(true);
  };

  const handleImageError = (e: React.SyntheticEvent<HTMLImageElement>) => {
    console.error('Failed to load memory image:', src);
    console.error('Attempted URL:', e.currentTarget.src);
    e.currentTarget.src = '/placeholder-image.jpg';
  };

  // Zoom handlers
  const handleWheel = (e: React.WheelEvent) => {
    if (!enableZoomPan) return;
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.1 : 0.1;
    setScale(prev => Math.min(Math.max(1, prev + delta), 4));
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!enableZoomPan || scale === 1) return;
    setIsDragging(true);
    setDragStart({ x: e.clientX - position.x, y: e.clientY - position.y });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!enableZoomPan || !isDragging) return;
    setPosition({
      x: e.clientX - dragStart.x,
      y: e.clientY - dragStart.y
    });
  };

  const handleMouseUp = () => {
    setIsDragging(false);
  };

  const resetZoom = () => {
    setScale(1);
    setPosition({ x: 0, y: 0 });
  };

  const zoomIn = () => {
    setScale(prev => Math.min(prev + 0.25, 4));
  };

  const zoomOut = () => {
    setScale(prev => Math.max(prev - 0.25, 1));
  };

  return (
    <div className={zoomControlsPosition === "side" ? "flex w-full min-w-0 items-start gap-2" : ""}>
      <div 
        ref={imageContainerRef}
      className={`group relative rounded-lg overflow-hidden ${enableZoomPan ? 'cursor-move' : 'cursor-pointer'} ${zoomControlsPosition === "side" ? "min-w-0 flex-1" : ""} ${className}`}
      style={{ 
        // Grid thumbnails stay square; the dialog keeps the image's natural ratio.
        aspectRatio: fixedAspectRatio || (squarePreview ? "1 / 1" : isLoaded ? aspectRatio : "1 / 1"),
        // Keep the full-size viewer inside the available device viewport.
        maxHeight: squarePreview
          ? undefined
          : fitToViewport
            ? "min(45rem, calc(100dvh - 14rem))"
            : isVerticalImage
              ? '45rem'
              : '24rem',
        maxWidth: squarePreview || fitToViewport
          ? '100%'
          : isVerticalImage
            ? '25rem'
            : '100%',
        width: squarePreview || zoomControlsPosition === "side" ? '100%' : 'fit-content',
        margin: squarePreview || zoomControlsPosition === "side" ? undefined : '0 auto'
      }}
      onClick={!enableZoomPan ? onImageClick : undefined}
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      data-testid="enhanced-image-viewer"
    >
      <img
        src={getMemoryImageUrl(src)}
        alt={alt}
        className={imageFit === "contain" ? "w-full h-full object-contain" : "w-full h-full object-cover"}
        style={enableZoomPan ? {
          transform: `scale(${scale}) translate(${position.x / scale}px, ${position.y / scale}px)`,
          transition: isDragging ? 'none' : 'transform 0.1s ease-out'
        } : undefined}
        onLoad={handleImageLoad}
        onError={handleImageError}
        data-testid="memory-image"
        draggable={false}
      />
      
      {/* Hover overlay - only show when zoom/pan is not enabled */}
      {!enableZoomPan && (
        <div className="absolute inset-0 bg-black bg-opacity-0 group-hover:bg-opacity-30 transition-opacity flex items-center justify-center">
          {viewerMode ? (
            <div className="text-white transform scale-0 group-hover:scale-100 transition-transform text-center">
              <Search className="mx-auto text-2xl mb-2" />
              {title && <div className="text-sm font-medium">{title}</div>}
              {eventDate && <div className="text-xs">{eventDate}</div>}
              {category && (
                <div className="text-xs opacity-80 capitalize">{category.replace('_', ' ')}</div>
              )}
            </div>
          ) : (
            <div className="p-3 text-white transform translate-y-full group-hover:translate-y-0 transition-transform flex items-end">
              <div>
                {title && <div className="text-sm font-medium">{title}</div>}
                {eventDate && <div className="text-xs">{eventDate}</div>}
                {category && (
                  <div className="text-xs opacity-80 capitalize">{category.replace('_', ' ')}</div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
      
      {/* Zoom controls */}
      {enableZoomPan && zoomControlsPosition === "overlay" && (
        <div className="absolute top-2 right-2 flex flex-col gap-1 bg-black/50 rounded-lg p-1">
          <button
            onClick={(e) => { e.stopPropagation(); zoomIn(); }}
            className="p-1.5 hover:bg-white/20 rounded transition-colors"
            title="Zoom In"
          >
            <ZoomIn className="h-4 w-4 text-white" />
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); zoomOut(); }}
            className="p-1.5 hover:bg-white/20 rounded transition-colors"
            title="Zoom Out"
          >
            <ZoomOut className="h-4 w-4 text-white" />
          </button>
          <button
            onClick={(e) => { e.stopPropagation(); resetZoom(); }}
            className="p-1.5 hover:bg-white/20 rounded transition-colors"
            title="Reset View"
          >
            <RotateCcw className="h-4 w-4 text-white" />
          </button>
        </div>
      )}
      </div>
      {enableZoomPan && zoomControlsPosition === "side" && (
        <div className="flex shrink-0 flex-col gap-1 rounded-lg bg-black/50 p-1">
          <button onClick={(e) => { e.stopPropagation(); zoomIn(); }} className="p-1.5 hover:bg-white/20 rounded transition-colors" title="Zoom In">
            <ZoomIn className="h-4 w-4 text-white" />
          </button>
          <button onClick={(e) => { e.stopPropagation(); zoomOut(); }} className="p-1.5 hover:bg-white/20 rounded transition-colors" title="Zoom Out">
            <ZoomOut className="h-4 w-4 text-white" />
          </button>
          <button onClick={(e) => { e.stopPropagation(); resetZoom(); }} className="p-1.5 hover:bg-white/20 rounded transition-colors" title="Reset View">
            <RotateCcw className="h-4 w-4 text-white" />
          </button>
        </div>
      )}
    </div>
  );
}