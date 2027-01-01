import React, { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import LoadingSplash from "@/components/LoadingSplash";
import { useAnimatedDropdown } from "@/hooks/use-animated-dropdown";
import { useLocation, useRoute } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { NotificationCenter } from "@/components/NotificationCenter";
import { Card, CardContent } from "@/components/ui/card";
import { ArrowLeft, ArrowRight, Download, ZoomIn, ZoomOut, Share2, BookOpen, FileText, Calendar, ChevronLeft, Menu, Settings, ShoppingCart, Plus, LogOut, Home, Bell, X, BookOpenCheck, Lock, Check } from 'lucide-react';
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import type { Yearbook, School, TableOfContentsItem, Notification } from "@shared/schema";
import { useIsMobile } from "@/hooks/use-mobile";
import { getSecureImageUrl } from "@/lib/secure-image";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { navigationTracker } from "@/lib/navigation";

const YEARBOOK_RETURN_CONTEXT_KEY = "yearbook-return-context";

// Track only in-flight reader preloads. Once an image has loaded and decoded,
// the browser owns its resource cache; retaining resolved promises here would
// unnecessarily keep an ever-changing list of old pages alive.
type YearbookPreloadEntry = {
  promise: Promise<void>;
  priority: "high" | "low";
  image: HTMLImageElement;
  cancel: () => void;
};
const yearbookImagePreloadCache = new Map<string, YearbookPreloadEntry>();
const MAX_YEARBOOK_PRELOADS = 8;

function preloadYearbookImage(
  url: string,
  priority: "high" | "low" = "low",
  srcSet?: string,
  maxPreloads = MAX_YEARBOOK_PRELOADS,
) {
  // A URL can be delivered with different responsive candidates. Keep those
  // preload entries separate so a narrow-screen warmup cannot suppress a
  // later desktop-sized request (or vice versa).
  const cacheKey = srcSet ? `${url}::${srcSet}` : url;
  const cached = yearbookImagePreloadCache.get(cacheKey);
  if (cached) {
    // A page that becomes the immediate navigation target should be promoted
    // instead of waiting behind speculative neighbour requests.
    if (priority === "high" && cached.priority === "low") {
      cached.priority = "high";
      cached.image.fetchPriority = "high";
    }
    yearbookImagePreloadCache.delete(cacheKey);
    yearbookImagePreloadCache.set(cacheKey, cached);
    return cached.promise;
  }

  const image = new Image();
  image.decoding = "async";
  image.fetchPriority = priority;
  if (srcSet) {
    image.srcset = srcSet;
    image.sizes = "(max-width: 768px) 100vw, 50vw";
  }

  let loading: Promise<void>;
  let finishLoading: () => void = () => undefined;
  loading = new Promise<void>((resolve) => {
    let settled = false;
    finishLoading = () => {
      if (settled) return;
      settled = true;
      image.onload = null;
      image.onerror = null;
      if (yearbookImagePreloadCache.get(cacheKey)?.promise === loading) {
        yearbookImagePreloadCache.delete(cacheKey);
      }
      resolve();
    };
    image.onload = () => {
      // Decode before releasing the preload entry so navigation is less likely
      // to pause on image decoding.
      if (typeof image.decode === "function") {
        void image.decode().catch(() => undefined).then(finishLoading);
      } else {
        finishLoading();
      }
    };
    image.onerror = finishLoading;
  });

  const entry: YearbookPreloadEntry = {
    promise: loading,
    priority,
    image,
    cancel: () => {
      image.onload = null;
      image.onerror = null;
      image.removeAttribute("src");
      image.removeAttribute("srcset");
      finishLoading();
    },
  };
  yearbookImagePreloadCache.set(cacheKey, entry);

  // Bound simultaneous requests. If the queue grows, cancel its oldest
  // in-flight item rather than allowing abandoned page requests to pile up.
  while (yearbookImagePreloadCache.size > maxPreloads) {
    // Preserve active navigation targets; evict the oldest speculative request
    // first, falling back to the oldest entry only if every request is urgent.
    const oldestLowPriorityKey = Array.from(yearbookImagePreloadCache.entries())
      .find(([, entry]) => entry.priority === "low")?.[0];
    const oldestKey = oldestLowPriorityKey || yearbookImagePreloadCache.keys().next().value;
    if (!oldestKey) break;
    yearbookImagePreloadCache.get(oldestKey)?.cancel();
  }

  image.src = url;
  if (image.complete) {
    if (image.naturalWidth > 0 && typeof image.decode === "function") {
      void image.decode().catch(() => undefined).then(finishLoading);
    } else {
      finishLoading();
    }
  }
  return loading;
}

const YearbookPageImage = React.memo(function YearbookPageImage({
  src,
  srcSet,
  alt,
  className,
  isPreviewBlurred = false,
}: {
  src: string | null;
  srcSet?: string;
  alt: string;
  className: string;
  isPreviewBlurred?: boolean;
}) {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [renderSrc, setRenderSrc] = useState<string | null>(null);
  const isProtectedPage = !!src?.startsWith("/api/yearbook-page-image/");
  const loaded = !!src && !!renderSrc && loadedSrc === src;

  // Protected interior pages require the signed-in account token. Fetching
  // them as blobs keeps that credential out of URLs and prevents the browser
  // from receiving the underlying Cloudinary/local asset address.
  useEffect(() => {
    if (!src) {
      setRenderSrc(null);
      setLoadedSrc(null);
      return;
    }

    if (!src.startsWith("/api/yearbook-page-image/")) {
      setRenderSrc(src);
      return;
    }

    const controller = new AbortController();
    let objectUrl: string | null = null;
    setRenderSrc(null);
    setLoadedSrc(null);

    const authToken = localStorage.getItem("authToken");
    const headers: Record<string, string> = {};
    if (authToken) headers.Authorization = `Bearer ${authToken}`;

    fetch(src, {
      credentials: "include",
      headers,
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error("Unable to load protected Yearbook page");
        return response.blob();
      })
      .then((imageBlob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(imageBlob);
        setRenderSrc(objectUrl);
      })
      .catch((error) => {
        if (error?.name !== "AbortError") {
          console.error("Protected Yearbook page could not be loaded:", error);
        }
      });

    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0b1d3a]">
      {!loaded && src && (
        <div
          aria-hidden="true"
          className="absolute inset-0 animate-pulse bg-gradient-to-br from-white/[0.025] via-white/[0.07] to-white/[0.025]"
        />
      )}
      {renderSrc ? (
        <img
          src={renderSrc}
          srcSet={isProtectedPage ? undefined : srcSet}
          sizes="(max-width: 768px) 100vw, 50vw"
          alt={alt}
          decoding="async"
          loading="eager"
          fetchPriority="high"
          draggable={false}
          onContextMenu={isProtectedPage ? (event) => event.preventDefault() : undefined}
          onLoad={() => setLoadedSrc(src)}
          onError={() => setLoadedSrc(src)}
          className={`${className} transition-[opacity,filter] duration-150 ${isPreviewBlurred ? "blur-[10px] scale-[1.04]" : ""} ${loaded ? "opacity-100" : "opacity-0"}`}
        />
      ) : isPreviewBlurred ? (
        <div aria-hidden="true" className="absolute inset-0 overflow-hidden">
          <div className="absolute -inset-8 bg-[radial-gradient(ellipse_at_30%_25%,rgba(148,163,184,0.45),transparent_48%),radial-gradient(ellipse_at_75%_70%,rgba(59,130,246,0.3),transparent_50%)] blur-2xl" />
          <div className="absolute inset-0 bg-[#07152f]/55" />
        </div>
      ) : null}
      {isPreviewBlurred && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-950/10">
          <Lock
            className="h-10 w-10 text-white drop-shadow-lg sm:h-12 sm:w-12"
            strokeWidth={2.25}
            aria-label="Preview locked"
            role="img"
          />
        </div>
      )}
    </div>
  );
});

export default function DynamicYearbookViewer() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  
  // Check for both route patterns: /waibuk/:year and /yearbook/:schoolId/:year
  const [matchWaibuk, paramsWaibuk] = useRoute("/waibuk/:year");
  const [matchYearbook, paramsYearbook] = useRoute("/yearbook/:schoolId/:year");
  
  // Extract parameters from whichever route matched
  const year = paramsYearbook?.year || paramsWaibuk?.year || "2000";
  const schoolIdFromRoute = paramsYearbook?.schoolId;
  
  // Get school ID and preview mode from URL parameters (fallback for waibuk route)
  const urlParams = new URLSearchParams(window.location.search);
  const schoolIdFromQuery = urlParams.get('school');
  const schoolId = schoolIdFromRoute || schoolIdFromQuery;
  const yearbookId = urlParams.get('yearbookId');
  const isPreviewMode = urlParams.get('preview') === 'true';
  
  const [user, setUser] = useState<any>(null);
  const [isUserInitialized, setIsUserInitialized] = useState(false);
  const [currentPage, setCurrentPage] = useState(0);
  const [isPreviewAddingToCart, setIsPreviewAddingToCart] = useState(false);
  const [isPreviewAddedToCart, setIsPreviewAddedToCart] = useState(false);
  const [pageTurnDirection, setPageTurnDirection] = useState<'next' | 'previous'>('next');
  const pageTurnFrameRef = useRef<HTMLDivElement>(null);
  const hasMountedPageTurnRef = useRef(false);
  const pageTurnAnimationRef = useRef<Animation | null>(null);
  const [zoomLevel, setZoomLevel] = useState(100);
  const [viewMode, setViewMode] = useState('cover');
  const [isSpreadView, setIsSpreadView] = useState(true); // Manual toggle for single vs spread view
  const [readerViewportHeight, setReaderViewportHeight] = useState(
    () => typeof window !== 'undefined' ? window.innerHeight : 900
  );

  // Recalculate the spread's height budget when the browser is resized or
  // rotated. This keeps landscape-oriented screens from clipping the reader.
  useEffect(() => {
    const updateReaderViewportHeight = () => setReaderViewportHeight(window.innerHeight);
    window.addEventListener('resize', updateReaderViewportHeight, { passive: true });
    window.addEventListener('orientationchange', updateReaderViewportHeight, { passive: true });
    return () => {
      window.removeEventListener('resize', updateReaderViewportHeight);
      window.removeEventListener('orientationchange', updateReaderViewportHeight);
    };
  }, []);

  // Pan/drag states
  const [isPanning, setIsPanning] = useState(false);
  const panOffsetRef = useRef({ x: 0, y: 0 });
  const lastPanPointRef = useRef({ x: 0, y: 0 });
  const startPanPointRef = useRef({ x: 0, y: 0 });
  const [showHamburgerMenu, setShowHamburgerMenu] = useAnimatedDropdown("hamburger");
  const [isNavigationOpen, setIsNavigationOpen] = useState(false);
  const [showNotifications, setShowNotifications] = useAnimatedDropdown("notification");
  const viewportRef = useRef<HTMLDivElement>(null);
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const swipeHandledRef = useRef(false);
  const pinchStartDistanceRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef(100);

  // Animate the stable viewer frame instead of remounting its image subtree.
  // Keeping page images mounted preserves their loaded/decoded state between turns.
  useLayoutEffect(() => {
    const frame = pageTurnFrameRef.current;
    if (!frame) {
      // The yearbook may still be loading on the component's first effect pass.
      hasMountedPageTurnRef.current = true;
      return;
    }

    if (!hasMountedPageTurnRef.current) {
      hasMountedPageTurnRef.current = true;
      return;
    }

    // A new page target always supersedes the previous transition. This keeps
    // rapid clicks/swipes from stacking animations or leaving an old frame moving.
    pageTurnAnimationRef.current?.cancel();
    pageTurnAnimationRef.current = null;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const offset = pageTurnDirection === "next" ? 18 : -18;
    const animation = frame.animate(
      [
        { opacity: 0.88, transform: `translate3d(${offset}px, 0, 0)` },
        { opacity: 1, transform: "translate3d(0, 0, 0)" },
      ],
      {
        duration: 180,
        easing: "cubic-bezier(.2,.7,.25,1)",
        fill: "none",
      },
    );
    pageTurnAnimationRef.current = animation;

    animation.onfinish = () => {
      if (pageTurnAnimationRef.current === animation) {
        pageTurnAnimationRef.current = null;
      }
    };

    return () => {
      animation.cancel();
      if (pageTurnAnimationRef.current === animation) {
        pageTurnAnimationRef.current = null;
      }
    };
  }, [currentPage, viewMode, pageTurnDirection]);

  // Use both yearbook orientation and mobile detection
  const [isPortrait, setIsPortrait] = useState(true); // default portrait
  const isMobile = useIsMobile();

  // Update pan directly on the viewport so pointer movement does not re-render
  // the full yearbook page tree on every mouse/touch event.
  const resetPanOffset = () => {
    panOffsetRef.current = { x: 0, y: 0 };
    viewportRef.current?.style.setProperty('--pan-x', '0px');
    viewportRef.current?.style.setProperty('--pan-y', '0px');
  };

  const updatePanOffset = (deltaX: number, deltaY: number, maxOffset: number) => {
    const next = {
      x: Math.max(-maxOffset, Math.min(maxOffset, panOffsetRef.current.x + deltaX)),
      y: Math.max(-maxOffset, Math.min(maxOffset, panOffsetRef.current.y + deltaY)),
    };
    panOffsetRef.current = next;
    viewportRef.current?.style.setProperty('--pan-x', next.x + 'px');
    viewportRef.current?.style.setProperty('--pan-y', next.y + 'px');
  };

  // Reset pan when changing pages or view mode.
  useEffect(() => {
    panOffsetRef.current = { x: 0, y: 0 };
    viewportRef.current?.style.setProperty('--pan-x', '0px');
    viewportRef.current?.style.setProperty('--pan-y', '0px');
  }, [currentPage, viewMode]);

  // Fetch yearbook data - use regular endpoint for preview mode, published endpoint for viewers
  const apiEndpoint = isPreviewMode
    ? `/api/yearbooks/${schoolId}/${year}?yearbookId=${yearbookId || ""}`
    : `/api/published-yearbooks/${schoolId}/${year}?yearbookId=${yearbookId || ""}`;
  const { data: yearbook, isLoading: yearbookLoading } = useQuery<Yearbook>({
    queryKey: [apiEndpoint, user?.id],
    // Wait until local authentication state is restored. The query function
    // reads the same localStorage value, so starting earlier causes a second
    // request when the user state is populated.
    enabled: !!schoolId && !!year && isUserInitialized,
    // Entitlements can change immediately after checkout; never keep an
    // anonymous/pre-purchase reader response indefinitely in the query cache.
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      const userData = localStorage.getItem("user");
      const storedUser = userData ? JSON.parse(userData) : null;
      const authToken = localStorage.getItem("authToken");
      const headers: Record<string, string> = {};
      if (authToken) {
        headers["Authorization"] = `Bearer ${authToken}`;
        if (storedUser?.authVersion !== undefined) {
          headers["X-Auth-Version"] = String(storedUser.authVersion);
        }
      }
      const res = await fetch(apiEndpoint, {
        credentials: "include",
        headers,
        cache: "no-store",
      });
      if (!res.ok) throw new Error("Yearbook not found");
      return res.json();
    },
  });

  // The reader can stay mounted while the user opens another Yearbook.
  // Reset only the local cart confirmation when that publication changes.
  useEffect(() => {
    setIsPreviewAddedToCart(false);
  }, [yearbook?.id]);

  // Compute page aspect ratio string for CSS (e.g. "3/4", "16/9")
  const pageAspectRatioStr: string = yearbook?.detectedAspectRatio
    ? yearbook.detectedAspectRatio
    : (yearbook?.orientation === 'landscape' ? '4/3' : '3/4');

  // Parse "W/H" fraction string to a numeric ratio
  const parseRatio = (r: string): number => {
    const parts = r.split('/');
    return parts.length === 2 ? parseFloat(parts[0]) / parseFloat(parts[1]) : parseFloat(r);
  };

  // Two-page spread aspect ratio (two pages placed side by side)
  const pageRatioNum = parseRatio(pageAspectRatioStr);
  const spreadAspectRatioStr = `${pageRatioNum * 2}`;

  // Update portrait flag based on detected aspect ratio (or legacy orientation)
  useEffect(() => {
    if (yearbook?.detectedAspectRatio) {
      setIsPortrait(parseRatio(yearbook.detectedAspectRatio) < 1);
    } else if (yearbook?.orientation) {
      setIsPortrait(yearbook.orientation === 'portrait');
    }
  }, [yearbook?.detectedAspectRatio, yearbook?.orientation, isMobile]);

  // Fetch school data
  const { data: school } = useQuery<School>({
    queryKey: ["/api/schools", schoolId],
    enabled: !!schoolId,
  });


  const { data: notifications = [] } = useQuery<Notification[]>({
    queryKey: ["/api/notifications", user?.id],
    enabled: !!user,
    queryFn: async () => {
      if (!user?.id) return [];
      const res = await fetch(`/api/notifications/${user.id}`);
      if (!res.ok) throw new Error("Failed to fetch notifications");
      return res.json();
    },
    // Keep the unread badge current on focus, but avoid polling while the
    // notification panel is closed.
    refetchInterval: showNotifications ? 30000 : false,
    refetchOnWindowFocus: true,
  });


  // Mark notification as read mutation
  const markNotificationReadMutation = useMutation({
    mutationFn: async (notificationId: string) => {
      await apiRequest("PATCH", `/api/notifications/${notificationId}/read`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/notifications", user?.id] });
    },
  });

  const handleMarkNotificationRead = (notificationId: string) => {
    markNotificationReadMutation.mutate(notificationId);
  };

  const unreadNotificationCount = notifications.filter(n => !n.isRead).length;

  // Pages are included in the yearbook data from the API
  const yearbookPages = (yearbook as any)?.pages || [];

  // Table of contents is included in the yearbook data from the API
  const tableOfContents = (yearbook as any)?.tableOfContents || [];

  const hasContent = !!yearbook && !!yearbookPages && yearbookPages.length > 0;
  const totalPages = yearbookPages?.length || 0;
  
  // Get front cover, back cover, and content pages
  const frontCover = yearbookPages?.find((p: any) => p.pageType === "front_cover");
  const backCover = yearbookPages?.find((p: any) => p.pageType === "back_cover");
  const contentPages = useMemo(
    () => yearbookPages
      .filter((page: any) => page.pageType === "content")
      .sort((a: any, b: any) => a.pageNumber - b.pageNumber),
    [yearbookPages]
  );

  // Start loading a target spread before React swaps the visible pages.
  // This matters most for jumps from the page selector or table of contents.
  const warmPageRange = (startIndex: number, count: number, priority: "high" | "low" = "low") => {
    contentPages.slice(Math.max(0, startIndex), Math.max(0, startIndex) + count).forEach((page: any) => {
      const sourceUrl = page?.viewerUrl || page?.imageUrl;
      if (sourceUrl?.startsWith("/api/yearbook-page-image/")) return;
      const imageUrl = sourceUrl ? getSecureImageUrl(sourceUrl) : null;
      if (imageUrl) {
        // Phones have less memory headroom: keep the speculative image queue
        // smaller while preserving the same visible-page loading behaviour.
        void preloadYearbookImage(
          imageUrl,
          priority,
          page?.viewerSrcSet,
          isMobile ? 3 : MAX_YEARBOOK_PRELOADS,
        );
      }
    });
  };

  const cancelLowPriorityPageRange = (startIndex: number, count: number) => {
    contentPages.slice(Math.max(0, startIndex), Math.max(0, startIndex) + count).forEach((page: any) => {
      const sourceUrl = page?.viewerUrl || page?.imageUrl;
      if (sourceUrl?.startsWith("/api/yearbook-page-image/")) return;
      const imageUrl = sourceUrl ? getSecureImageUrl(sourceUrl) : null;
      if (!imageUrl) return;
      const cacheKey = page?.viewerSrcSet ? `${imageUrl}::${page.viewerSrcSet}` : imageUrl;
      const entry = yearbookImagePreloadCache.get(cacheKey);
      if (entry?.priority === "low") entry.cancel();
    });
  };

  // Warm the immediate destination as soon as the current spread changes.
  // It is a high-priority request because it is the page the reader is most
  // likely to open next. More distant pages remain low-priority speculation.
  useEffect(() => {
    const spreadSize = viewMode === "spread" ? 2 : 1;
    const direction = pageTurnDirection === "previous" ? -1 : 1;
    const timers: number[] = [];
    const scheduledRanges: Array<{ start: number; count: number }> = [];

    const scheduleRange = (start: number, count: number, delay: number) => {
      const boundedStart = Math.max(0, start);
      if (boundedStart >= contentPages.length) return;
      const boundedCount = Math.min(count, contentPages.length - boundedStart);
      if (boundedCount <= 0) return;
      scheduledRanges.push({ start: boundedStart, count: boundedCount });
      timers.push(window.setTimeout(() => {
        warmPageRange(boundedStart, boundedCount, "low");
      }, delay));
    };

    if (viewMode === "cover") {
      scheduleRange(0, spreadSize, 0);
    } else if (viewMode !== "back") {
      scheduleRange(currentPage + direction * spreadSize, spreadSize, 0);
      scheduleRange(currentPage + direction * spreadSize * 2, spreadSize, 320);
      scheduleRange(currentPage - direction * spreadSize, spreadSize, 760);
    }

    return () => {
      timers.forEach(window.clearTimeout);
      // Cancel only speculative requests from the old reading position. The
      // preload helper protects promoted high-priority targets from cancellation.
      scheduledRanges.forEach(({ start, count }) => {
        cancelLowPriorityPageRange(start, count);
      });
    };
  }, [currentPage, viewMode, pageTurnDirection, contentPages]);

  useEffect(() => {
    const userData = localStorage.getItem("user");
    if (userData) {
      try {
        setUser(JSON.parse(userData));
      } catch {
        // Treat malformed local session data as a signed-out state.
        setUser(null);
      }
    }
    setIsUserInitialized(true);
  }, []);

  // Pointer coordinates and offsets stay in refs during drag; only the viewport
  // transform changes, avoiding a React render for every mouse movement.
  const handleMouseDown = (e: React.MouseEvent) => {
    if (zoomLevel > 100) {
      setIsPanning(true);
      const point = { x: e.clientX, y: e.clientY };
      lastPanPointRef.current = point;
      startPanPointRef.current = point;
      e.preventDefault();
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isPanning && zoomLevel > 100) {
      const deltaX = e.clientX - lastPanPointRef.current.x;
      const deltaY = e.clientY - lastPanPointRef.current.y;
      updatePanOffset(deltaX, deltaY, (zoomLevel - 100) * 3);
      lastPanPointRef.current = { x: e.clientX, y: e.clientY };
      e.preventDefault();
    }
  };

  const handleMouseUp = (e: React.MouseEvent) => {
    if (isPanning) {
      // Check if this was a click (very small movement) vs a drag
      const distanceMoved = Math.sqrt(
        Math.pow(e.clientX - startPanPointRef.current.x, 2) + 
        Math.pow(e.clientY - startPanPointRef.current.y, 2)
      );
      
      // If movement was minimal, treat as click for page navigation
      if (distanceMoved < 5 && zoomLevel <= 100) {
        const rect = e.currentTarget.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const isLeftSide = x < rect.width / 2;
        
        if (isLeftSide) {
          handlePrevious();
        } else {
          handleNext();
        }
      }
    }
    setIsPanning(false);
  };

  // Handle mobile pinch zoom, panning, and deliberate page swipes.
  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const firstTouch = e.touches[0];
      const secondTouch = e.touches[1];
      pinchStartDistanceRef.current = Math.hypot(
        secondTouch.clientX - firstTouch.clientX,
        secondTouch.clientY - firstTouch.clientY,
      );
      pinchStartZoomRef.current = zoomLevel;
      touchStartRef.current = null;
      swipeHandledRef.current = true;
      setIsPanning(false);
      e.preventDefault();
      return;
    }

    if (e.touches.length !== 1) {
      touchStartRef.current = null;
      return;
    }

    const point = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      time: Date.now(),
    };
    touchStartRef.current = point;
    swipeHandledRef.current = false;

    if (zoomLevel > 100) {
      setIsPanning(true);
      lastPanPointRef.current = point;
      startPanPointRef.current = point;
      e.preventDefault();
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchStartDistanceRef.current !== null) {
      const firstTouch = e.touches[0];
      const secondTouch = e.touches[1];
      const currentDistance = Math.hypot(
        secondTouch.clientX - firstTouch.clientX,
        secondTouch.clientY - firstTouch.clientY,
      );
      const rawZoom = pinchStartZoomRef.current * (currentDistance / pinchStartDistanceRef.current);
      const nextZoom = rawZoom < 100
        ? 100 - (100 - rawZoom) * 0.35
        : Math.min(rawZoom, 500);

      setZoomLevel(nextZoom);
      e.preventDefault();
      return;
    }

    if (e.touches.length !== 1) return;

    if (zoomLevel > 100) {
      e.preventDefault();

      if (isPanning) {
        const deltaX = (e.touches[0].clientX - lastPanPointRef.current.x) * 0.5;
        const deltaY = (e.touches[0].clientY - lastPanPointRef.current.y) * 0.5;
        updatePanOffset(deltaX, deltaY, (zoomLevel - 100) * 3);
        lastPanPointRef.current = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
        };
      }
      return;
    }

    const start = touchStartRef.current;
    if (!start) return;

    const deltaX = e.touches[0].clientX - start.x;
    const deltaY = e.touches[0].clientY - start.y;
    // Lock the gesture to horizontal navigation only after a clear horizontal intent.
    if (Math.abs(deltaX) > 12 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2) {
      swipeHandledRef.current = true;
      e.preventDefault();
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (pinchStartDistanceRef.current !== null) {
      pinchStartDistanceRef.current = null;
      touchStartRef.current = null;
      if (zoomLevel < 100) {
        setZoomLevel(100);
        resetPanOffset();
      }
      setIsPanning(false);
      return;
    }

    const start = touchStartRef.current;
    const touch = e.changedTouches[0];

    if (zoomLevel <= 100 && start && touch) {
      const deltaX = touch.clientX - start.x;
      const deltaY = touch.clientY - start.y;
      const elapsed = Date.now() - start.time;
      const viewportWidth = viewportRef.current?.clientWidth || window.innerWidth;
      const swipeThreshold = Math.min(88, Math.max(56, viewportWidth * 0.12));
      const isClearHorizontalSwipe =
        Math.abs(deltaX) >= swipeThreshold &&
        Math.abs(deltaX) > Math.abs(deltaY) * 1.2 &&
        elapsed <= 750;

      if (isClearHorizontalSwipe) {
        swipeHandledRef.current = true;
        e.preventDefault();
        if (deltaX > 0) {
          handlePrevious();
        } else {
          handleNext();
        }
      }
    }

    touchStartRef.current = null;
    setIsPanning(false);
  };

  const handleTouchCancel = () => {
    touchStartRef.current = null;
    pinchStartDistanceRef.current = null;
    swipeHandledRef.current = true;
    setIsPanning(false);
  };
  // Add mouse leave handler to stop panning if mouse leaves the area
  useEffect(() => {
    const handleMouseLeave = () => setIsPanning(false);
    const handleMouseUpGlobal = () => setIsPanning(false);

    document.addEventListener('mouseup', handleMouseUpGlobal);
    document.addEventListener('mouseleave', handleMouseLeave);

    return () => {
      document.removeEventListener('mouseup', handleMouseUpGlobal);
      document.removeEventListener('mouseleave', handleMouseLeave);
    };
  }, []);

  // Handle click outside hamburger menu and notifications to close them
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Element;
      
      if (showHamburgerMenu) {
        if (!target.closest('[data-testid="button-hamburger-menu"]') && !target.closest('.hamburger-dropdown')) {
          setShowHamburgerMenu(false);
        }
      }
      
      if (showNotifications) {
        if (!target.closest('[data-testid="button-notifications"]') && !target.closest('.notification-dropdown')) {
          setShowNotifications(false);
        }
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showHamburgerMenu, showNotifications]);

  // Auto-detect mobile and set to single page view
  useEffect(() => {
    if (isMobile) {
      setIsSpreadView(false);
    }
  }, [isMobile]);

  // Update view mode when spread view toggle changes
  useEffect(() => {
    if (viewMode === 'spread' || viewMode === 'single') {
      setViewMode(isSpreadView ? 'spread' : 'single');
    }
  }, [isSpreadView]);

  const handleBack = () => {
    // Browser history preserves the exact school yearbook tab URL.
    if (window.history.length > 1) {
      window.history.back();
      return;
    }

    // Directly opened viewers have no in-app page to return to.
    const schoolYearbooksRoute = school?.username
      ? `/${school.username}/yearbooks`
      : "/yearbook-finder";

    setLocation(schoolYearbooksRoute);
  };

  const handleReturnToSchoolPage = () => {
    const previousRoute = navigationTracker.hasPreviousRoute()
      ? navigationTracker.getPreviousRoute()
      : undefined;

    if (previousRoute === "/library") {
      sessionStorage.removeItem(YEARBOOK_RETURN_CONTEXT_KEY);
      navigationTracker.prepareForBackNavigation();
      setLocation("/library");
      navigationTracker.clear();
      return;
    }

    if (school?.username) {
      sessionStorage.setItem(YEARBOOK_RETURN_CONTEXT_KEY, JSON.stringify({
        schoolUsername: school.username,
        profileTab: "yearbooks",
      }));
    }

    setLocation("/search");
  };

  const handleAddPreviewToCart = async () => {
    if (isPreviewAddingToCart || isPreviewAddedToCart) return;
    if (!user?.id) {
      setLocation("/login");
      return;
    }
    if (!schoolId || !yearbook) {
      toast({
        className: "border border-white/15 bg-[#0b1d3a] text-white shadow-xl",
        title: "Yearbook unavailable",
        description: "We couldn't identify this Yearbook. Please refresh the page and try again.",
        variant: "destructive",
      });
      return;
    }

    setIsPreviewAddingToCart(true);
    try {
      await apiRequest("POST", "/api/cart", {
        itemType: "yearbook",
        userId: user.id,
        schoolId,
        year: Number(year),
        price: String(yearbook.price ?? "0"),
      });

      // Refresh the cart immediately and keep the reader open for continued previewing.
      await queryClient.invalidateQueries({ queryKey: ["/api/cart", user.id] });
      setIsPreviewAddedToCart(true);
      toast({
        className: "border border-white/15 bg-[#0b1d3a] text-white shadow-xl",
        title: "Added to cart",
        description: "This Yearbook is now in your cart.",
      });
    } catch (error: any) {
      const rawMessage = error?.message || "";
      let message = rawMessage;
      const responseBody = rawMessage.match(/:\\s*(\\{.*\\})$/s)?.[1];
      if (responseBody) {
        try {
          message = JSON.parse(responseBody).message || rawMessage;
        } catch {
          message = rawMessage;
        }
      }
      const alreadyInCart = /already in cart/i.test(message);
      if (alreadyInCart) {
        setIsPreviewAddedToCart(true);
        await queryClient.invalidateQueries({ queryKey: ["/api/cart", user.id] });
      }
      toast({
        className: "border border-white/15 bg-[#0b1d3a] text-white shadow-xl",
        title: alreadyInCart ? "Already in cart" : "Could not add to cart",
        description: alreadyInCart
          ? "This Yearbook is already in your cart."
          : message || "Please try again.",
        variant: alreadyInCart ? "default" : "destructive",
      });
    } finally {
      setIsPreviewAddingToCart(false);
    }
  };

  const handleDownload = async () => {
    if (!hasContent) {
      alert(`Yearbook for ${year} is not available yet.`);
      return;
    }
    
    try {
      // Create a zip file with all the yearbook images
      // For now, we'll download individual images
      if (frontCover) {
        const link = document.createElement('a');
        link.href = getSecureImageUrl(frontCover.imageUrl) || frontCover.imageUrl;
        link.download = `${yearbook?.title || 'yearbook'}-front-cover.jpg`;
        link.click();
      }
      
      alert('Download started! Note: Full yearbook download feature coming soon.');
    } catch (error) {
      alert('Download failed. Please try again.');
    }
  };

  const handleZoomIn = () => {
    setZoomLevel(prev => {
      const newZoom = Math.min(prev + 25, 500);
      if (newZoom > prev) {
        resetPanOffset();
      }
      return newZoom;
    });
  };

  const handleZoomOut = () => {
    setZoomLevel(prev => {
      const newZoom = Math.max(prev - 25, 100);
      if (newZoom <= 100) {
        resetPanOffset();
      }
      return newZoom;
    });
  };


  const handleShare = () => {
    if (navigator.share && yearbook && school) {
      navigator.share({
        title: `${yearbook.title} - ${school.name}`,
        text: `Check out the ${yearbook.year} yearbook from ${school.name}`,
        url: window.location.href,
      });
    } else {
      navigator.clipboard.writeText(window.location.href);
      alert('Link copied to clipboard!');
    }
  };

  const goToPage = (page: number) => {
    if (!hasContent) return;
    
    if (page === 0) {
      setViewMode('cover');
      setCurrentPage(0);
    } else if (frontCover && page === 1) {
      setViewMode('cover');
      setCurrentPage(0);
    } else if (backCover && page === totalPages - 1) {
      setViewMode('back');
      setCurrentPage(totalPages - 1);
    } else {
      // Use manual toggle for view mode
      if (!isSpreadView) {
        setViewMode('single');
        const contentPageIndex = Math.max(0, page - (frontCover ? 1 : 0));
        setPageTurnDirection(contentPageIndex >= currentPage ? "next" : "previous");
        setCurrentPage(contentPageIndex);
      } else {
        // Show two-page spreads
        setViewMode('spread');
        const contentPageIndex = Math.max(0, page - (frontCover ? 1 : 0));
        
        // Calculate the spread position to show correct two-page spread
        // For odd pages (1, 3, 5, etc.), show them on the left with next page on right
        // For even pages (2, 4, 6, etc.), show them on the right with previous page on left
        let spreadIndex;
        if (contentPageIndex % 2 === 0) {
          // Even index (odd page number) - this should be the left page
          spreadIndex = contentPageIndex;
        } else {
          // Odd index (even page number) - this should be on the right, so show previous spread
          spreadIndex = contentPageIndex - 1;
        }
        
        const targetSpread = Math.max(0, spreadIndex);
        setPageTurnDirection(targetSpread >= currentPage ? "next" : "previous");
        warmPageRange(targetSpread, 2, "high");
        setCurrentPage(targetSpread);
      }
    }
  };

  const handleCoverClick = () => {
    if (swipeHandledRef.current) {
      swipeHandledRef.current = false;
      return;
    }
    if (!hasContent) return;
    setViewMode(isSpreadView ? 'spread' : 'single');
    setCurrentPage(0); // Start with first content page
  };

  const handleBackCoverClick = () => {
    if (!hasContent) return;
    setViewMode(isSpreadView ? 'spread' : 'single');
    // Go to the last content spread
    const lastContentIndex = isSpreadView ? Math.max(0, contentPages.length - 2) : contentPages.length - 1;
    setCurrentPage(lastContentIndex);
  };

  const handlePrevious = () => {
    if (!hasContent) return;
    setPageTurnDirection('previous');
    
    if (viewMode === 'cover') {
      return; // Can't go before front cover
    } else if (viewMode === 'back') {
      if (contentPages.length > 0) {
        const targetMode = isSpreadView ? 'spread' : 'single';
        setViewMode(targetMode);
        const lastContentIndex = targetMode === 'single' ? contentPages.length - 1 : Math.max(0, contentPages.length - 2);
        setCurrentPage(lastContentIndex);
      } else if (frontCover) {
        setViewMode('cover');
        setCurrentPage(0);
      }
    } else if (viewMode === 'spread') {
      if (currentPage <= 0) {
        if (frontCover) {
          setViewMode('cover');
          setCurrentPage(0);
        }
      } else {
        const previousPage = Math.max(0, currentPage - 2);
        warmPageRange(previousPage, 2, "high");
        setCurrentPage(previousPage);
      }
    } else if (viewMode === 'single') {
      if (currentPage <= 0) {
        if (frontCover) {
          setViewMode('cover');
          setCurrentPage(0);
        }
      } else {
        const previousPage = Math.max(0, currentPage - 1);
        warmPageRange(previousPage, 1, "high");
        setCurrentPage(previousPage);
      }
    }
  };

  const handleNext = () => {
    if (!hasContent) return;
    setPageTurnDirection('next');
    
    if (viewMode === 'cover') {
      if (contentPages.length > 0) {
        const targetMode = isSpreadView ? 'spread' : 'single';
        setViewMode(targetMode);
        setCurrentPage(0);
      } else if (backCover) {
        setViewMode('back');
        setCurrentPage(totalPages - 1);
      }
    } else if (viewMode === 'back') {
      return; // Can't go past back cover
    } else if (viewMode === 'spread') {
      if (currentPage + 2 >= contentPages.length) {
        if (backCover) {
          setViewMode('back');
          setCurrentPage(totalPages - 1);
        }
      } else {
        const nextPage = Math.min(contentPages.length - 2, currentPage + 2);
        warmPageRange(nextPage, 2, "high");
        setCurrentPage(nextPage);
      }
    } else if (viewMode === 'single') {
      if (currentPage + 1 >= contentPages.length) {
        if (backCover) {
          setViewMode('back');
          setCurrentPage(totalPages - 1);
        }
      } else {
        warmPageRange(currentPage + 1, 1, "high");
        setCurrentPage(currentPage + 1);
      }
    }
  };

  // Touch area click handlers (only when not panning)
  const handleLeftTouchArea = (e: React.MouseEvent | React.TouchEvent) => {
    if (!isPanning && zoomLevel <= 100) {
      e.preventDefault();
      e.stopPropagation();
      handlePrevious();
    }
  };

  const handleRightTouchArea = (e: React.MouseEvent | React.TouchEvent) => {
    if (!isPanning && zoomLevel <= 100) {
      e.preventDefault();
      e.stopPropagation();
      handleNext();
    }
  };

  const handlePageSelect = (pageNumber: number) => {
    if (!contentPages.length) return;

    const contentPageIndex = Math.max(
      0,
      Math.min(contentPages.length - 1, pageNumber - 1),
    );
    const targetPage = isSpreadView && contentPageIndex % 2 !== 0
      ? contentPageIndex - 1
      : contentPageIndex;

    setIsNavigationOpen(false);
    setPageTurnDirection(targetPage >= currentPage ? "next" : "previous");
    setViewMode(isSpreadView ? 'spread' : 'single');
    setCurrentPage(targetPage);
  };

  const renderPageSelector = () => {
    if (!contentPages.length || (viewMode !== 'single' && viewMode !== 'spread')) {
      return null;
    }

    const displayedPage = Math.min(currentPage + 1, contentPages.length);

    return (
      <div className="flex items-center justify-center gap-2 mt-3 mb-2 text-sm text-white">
        <label htmlFor="yearbook-page-select">Page</label>
        <select
          id="yearbook-page-select"
          value={displayedPage}
          onChange={(e) => handlePageSelect(Number(e.target.value))}
          className="rounded-md border border-white/15 bg-white/[0.05] px-2 py-1 text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          aria-label="Select yearbook page"
          data-testid="select-yearbook-page"
        >
          {contentPages.map((_, index) => (
            <option key={index} value={index + 1} className="text-gray-900">
              {index + 1}
            </option>
          ))}
        </select>
        <span>of {contentPages.length}</span>
      </div>
    );
  };

  // Show loading state while fetching data
  if (!isUserInitialized || yearbookLoading) {
    return <LoadingSplash />;
  }

  // Render empty state for years without content
  const renderEmptyState = () => (
    <div className="flex min-h-[62vh] items-center justify-center px-3 py-10 sm:min-h-[68vh] sm:px-6">
      <div className="w-full max-w-2xl rounded-2xl border border-white/15 bg-slate-950/40 px-6 py-10 text-center text-white sm:px-12 sm:py-14">
        <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl border border-blue-400/25 bg-blue-500/10">
          <FileText className="h-8 w-8 text-blue-300" />
        </div>
        <span className="inline-flex items-center rounded-full border border-blue-400/25 bg-blue-500/10 px-3 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-blue-200">
          Yearbook archive
        </span>
        <h2 className="mt-5 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
          The {year} yearbook isn’t available
        </h2>
        <div className="mx-auto mt-8 flex max-w-sm flex-col gap-3 sm:flex-row sm:justify-center">
          <Button
            onClick={handleReturnToSchoolPage}
            className="h-11 bg-blue-600 px-5 text-white hover:bg-blue-500"
            data-testid="button-return-to-school-from-empty"
          >
            <ArrowLeft className="mr-2 h-4 w-4" />
            Return to school
          </Button>
          <Button
            onClick={handleBack}
            variant="outline"
            className="h-11 border-white/15 bg-white/[0.05] px-5 text-white hover:bg-white/10 hover:text-white"
          >
            Back to previous page
          </Button>
        </div>
      </div>
    </div>
  );

  const renderPageView = () => {
    // A single page and either cover share one frame; spreads reserve exactly
    // two of those page widths plus a small allowance for the centre binding.
    // Covers use the same responsive height/width rules as a single page in a spread,
    // rather than the old fixed 420/520px caps.
    const availableReaderHeight = Math.max(180, readerViewportHeight - 220);
    const singlePageMaxWidth = `min(100%, 640px, ${availableReaderHeight * pageRatioNum}px)`;
    // The parent column supplies the width limit (100%); the calculated pixel
    // limit supplies the height limit while preserving the spread's true ratio.
    const spreadMaxWidth = `min(100%, 1280px, ${availableReaderHeight * pageRatioNum * 2}px)`;

    if (!hasContent) {
      return renderEmptyState();
    }

    if (viewMode === 'cover') {
      return (
        <div className="flex justify-center items-center min-h-[60vh] sm:min-h-[70vh] relative">
          <div 
            ref={viewportRef}
            className="relative overflow-hidden rounded-xl border border-white/15 bg-slate-950/40 shadow-none w-full"
            style={{
              maxWidth: singlePageMaxWidth,
              aspectRatio: pageAspectRatioStr,
              // Keep vertical page scrolling native at fit-to-page size, while
              // routing pinch and drag gestures to the reader when zoomed.
              touchAction: 'none',
              WebkitUserSelect: 'none',
              userSelect: 'none'
            }}
          >
            <div 
              className="bg-[#0b1d3a] cursor-pointer transition-colors mx-auto relative"
              style={{
                width: '100%',
                height: '100%',
                aspectRatio: pageAspectRatioStr,
                transform: `scale(${zoomLevel / 100}) translate(var(--pan-x, 0px), var(--pan-y, 0px))`,
                transformOrigin: 'center center',
                touchAction: 'auto'
              }}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              onTouchCancel={handleTouchCancel}
              onClick={zoomLevel <= 100 ? handleCoverClick : undefined}
            >
              {frontCover ? (
                <div className="h-full relative">
                  <YearbookPageImage
                    src={getSecureImageUrl(frontCover.viewerUrl || frontCover.imageUrl)}
                    srcSet={frontCover.viewerSrcSet}
                    alt="Front Cover"
                    className="w-full h-full object-contain bg-[#0b1d3a]"
                  />
                  <div className="absolute bottom-2 left-1/2 transform -translate-x-1/2 text-xs text-white bg-black/50 px-2 py-1 rounded">
                    {zoomLevel > 100 ? 'Drag to pan' : 'Click to open'}
                  </div>
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center p-4 sm:p-8 bg-[#0b1d3a] text-white">
                  <BookOpen className="h-12 w-12 sm:h-16 sm:w-16 mb-3 sm:mb-4 opacity-80" />
                  <h1 className="text-lg sm:text-3xl font-bold mb-1 sm:mb-2">{yearbook?.title}</h1>
                  <p className="text-base sm:text-xl opacity-80">{school?.name}</p>
                  <div className="mt-4 sm:mt-8 text-xs sm:text-sm opacity-60">
                    {zoomLevel > 100 ? 'Drag to pan' : 'Click to open'}
                  </div>
                </div>
              )}

              {!isMobile && zoomLevel <= 100 && (
                <div className="absolute inset-0 flex">
                  <div className="w-1/2 h-full z-10" onClick={handleLeftTouchArea} />
                  <div className="w-1/2 h-full z-10" onClick={handleRightTouchArea} />
                </div>
              )}
            </div>
          </div>
        </div>
      );
    } else if (viewMode === 'back') {
      return (
        <div className="flex justify-center items-center min-h-[60vh] sm:min-h-[70vh] relative">
          <div 
            ref={viewportRef}
            className="relative overflow-hidden rounded-xl border border-white/15 bg-slate-950/40 shadow-none w-full"
            style={{
              maxWidth: singlePageMaxWidth,
              aspectRatio: pageAspectRatioStr,
              // Keep vertical page scrolling native at fit-to-page size, while
              // routing pinch and drag gestures to the reader when zoomed.
              touchAction: 'none',
              WebkitUserSelect: 'none',
              userSelect: 'none'
            }}
          >
            <div 
              className="bg-[#0b1d3a] cursor-pointer transition-colors mx-auto relative"
              style={{
                width: '100%',
                height: '100%',
                aspectRatio: pageAspectRatioStr,
                transform: `scale(${zoomLevel / 100}) translate(var(--pan-x, 0px), var(--pan-y, 0px))`,
                transformOrigin: 'center center',
                touchAction: 'auto'
              }}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              onTouchCancel={handleTouchCancel}
              onClick={zoomLevel <= 100 ? handleBackCoverClick : undefined}
            >
              {backCover ? (
                <div className="h-full relative">
                  <YearbookPageImage
                    src={getSecureImageUrl(backCover.viewerUrl || backCover.imageUrl)}
                    srcSet={backCover.viewerSrcSet}
                    alt="Back Cover"
                    className="w-full h-full object-contain bg-[#0b1d3a]"
                  />
                  <div className="absolute bottom-2 left-1/2 transform -translate-x-1/2 text-xs text-white bg-black/50 px-2 py-1 rounded">
                    {zoomLevel > 100 ? 'Drag to pan' : 'Click to go back'}
                  </div>
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center p-4 sm:p-8 bg-[#0b1d3a] text-white">
                  <Calendar className="h-12 w-12 sm:h-16 sm:w-16 mb-3 sm:mb-4 opacity-80" />
                  <h2 className="text-lg sm:text-2xl font-bold mb-1 sm:mb-2">Back Cover</h2>
                  <p className="text-base sm:text-lg opacity-80">{yearbook?.year}</p>
                  <div className="mt-4 sm:mt-8 text-xs sm:text-sm opacity-60">
                    {zoomLevel > 100 ? 'Drag to pan' : 'Click to go back'}
                  </div>
                </div>
              )}

              {!isMobile && zoomLevel <= 100 && (
                <div className="absolute inset-0 flex">
                  <div className="w-1/2 h-full z-10" onClick={handleLeftTouchArea} />
                  <div className="w-1/2 h-full z-10" onClick={handleRightTouchArea} />
                </div>
              )}
            </div>
          </div>
        </div>
      );
    } else {
      // Book spread view
      const leftPage = currentPage;
      const rightPage = currentPage + 1;

      if (isPortrait) {
        // Single page view for portrait
        if (viewMode === 'single') {
          return (
            <div className="flex justify-center items-center min-h-[60vh] sm:min-h-[70vh] relative">
              <div 
                ref={viewportRef}
                className="relative overflow-hidden rounded-xl border border-white/15 bg-slate-950/40 shadow-none w-full"
                style={{
                  aspectRatio: pageAspectRatioStr,
                  maxWidth: singlePageMaxWidth,
                  // Allow ordinary vertical scrolling, but prevent browser-level
                  // pinch zoom from taking over the yearbook gesture.
                  touchAction: 'none',
                  WebkitUserSelect: 'none',
                  userSelect: 'none'
                }}
              >
                <div 
                  className="w-full h-full"
                  style={{
                    transform: `scale(${zoomLevel / 100}) translate(var(--pan-x, 0px), var(--pan-y, 0px))`,
                    transformOrigin: 'center center',
                    touchAction: 'auto'
                  }}
                  onMouseDown={handleMouseDown}
                  onMouseMove={handleMouseMove}
                  onMouseUp={handleMouseUp}
                  onTouchStart={handleTouchStart}
                  onTouchMove={handleTouchMove}
                  onTouchEnd={handleTouchEnd}
              onTouchCancel={handleTouchCancel}
                >
                  {/* Single Page */}
                  {contentPages[currentPage] && (
                    <div className="bg-[#0b1d3a] border border-white/10 relative w-full h-full">
                      <div className="h-full relative">
                        <YearbookPageImage
                    src={getSecureImageUrl(contentPages[currentPage].viewerUrl || contentPages[currentPage].imageUrl)}
                    srcSet={contentPages[currentPage].viewerSrcSet}
                    alt={contentPages[currentPage].title}
                    isPreviewBlurred={!!contentPages[currentPage].isPreviewBlurred}
                    className="w-full h-full object-contain bg-[#0b1d3a]"
                  />
                      </div>

                      {!isMobile && zoomLevel <= 100 && (
                        <div className="absolute inset-0 flex">
                          <div className="w-1/2 h-full z-10" onClick={handleLeftTouchArea} />
                          <div className="w-1/2 h-full z-10" onClick={handleRightTouchArea} />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        }
        
        // Two page spread view for portrait
        return (
          <div className="flex justify-center items-center min-h-[60vh] sm:min-h-[70vh] relative">
            <div 
              ref={viewportRef}
              className="relative overflow-hidden rounded-xl border border-white/15 bg-slate-950/40 shadow-none w-full"
              style={{
                aspectRatio: spreadAspectRatioStr,
                maxWidth: spreadMaxWidth,
                // Allow ordinary vertical scrolling, but prevent browser-level
                // pinch zoom from taking over the yearbook gesture.
                touchAction: 'none',
                WebkitUserSelect: 'none',
                userSelect: 'none'
              }}
            >
              <div 
                className="flex space-x-0 w-full h-full"
                style={{
                  transform: `scale(${zoomLevel / 100}) translate(var(--pan-x, 0px), var(--pan-y, 0px))`,
                  transformOrigin: 'center center',
                  touchAction: 'auto'
                }}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
              onTouchCancel={handleTouchCancel}
              >
                {/* Left Page */}
                {contentPages[currentPage] && (
                  <div className="bg-[#0b1d3a] border border-white/10 relative flex-1"
                       style={{ aspectRatio: pageAspectRatioStr }}>
                    <div className="h-full relative">
                      <YearbookPageImage
                    src={getSecureImageUrl(contentPages[currentPage].viewerUrl || contentPages[currentPage].imageUrl)}
                    srcSet={contentPages[currentPage].viewerSrcSet}
                    alt={contentPages[currentPage].title}
                    isPreviewBlurred={!!contentPages[currentPage].isPreviewBlurred}
                    className="w-full h-full object-contain bg-[#0b1d3a]"
                  />
                    </div>

                    {!isMobile && zoomLevel <= 100 && (
                      <div className="absolute inset-0 z-10" onClick={handleLeftTouchArea} />
                    )}
                  </div>
                )}

                {/* Right Page */}
                {contentPages[currentPage + 1] && (
                  <div className="bg-[#0b1d3a] border border-white/10 relative flex-1"
                       style={{ aspectRatio: pageAspectRatioStr }}>
                    <div className="h-full relative">
                      <YearbookPageImage
                    src={getSecureImageUrl(contentPages[currentPage + 1].viewerUrl || contentPages[currentPage + 1].imageUrl)}
                    srcSet={contentPages[currentPage + 1].viewerSrcSet}
                    alt={contentPages[currentPage + 1].title}
                    isPreviewBlurred={!!contentPages[currentPage + 1].isPreviewBlurred}
                    className="w-full h-full object-contain bg-[#0b1d3a]"
                  />
                    </div>

                    {!isMobile && zoomLevel <= 100 && (
                      <div className="absolute inset-0 z-10" onClick={handleRightTouchArea} />
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      } else if (viewMode === 'single') {
        // Landscape single page view. Apply the same height-aware sizing as covers
        // so wide pages stay fully visible on shorter screens and never overflow
        // the reader vertically.
        return (
          <div className="flex justify-center items-center min-h-[60vh] sm:min-h-[70vh] relative">
            <div 
              ref={viewportRef}
              className="relative overflow-hidden rounded-xl border border-white/15 bg-slate-950/40 shadow-none w-full"
              style={{
                aspectRatio: pageAspectRatioStr,
                maxWidth: singlePageMaxWidth,
                touchAction: 'none',
                WebkitUserSelect: 'none',
                userSelect: 'none'
              }}
            >
              <div 
                className="w-full h-full"
                style={{
                  transform: `scale(${zoomLevel / 100}) translate(var(--pan-x, 0px), var(--pan-y, 0px))`,
                  transformOrigin: 'center center',
                  cursor: zoomLevel > 100 ? (isPanning ? 'grabbing' : 'grab') : 'pointer',
                  touchAction: 'auto'
                }}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
              onTouchCancel={handleTouchCancel}
              >
                {/* Single Page */}
                {contentPages[currentPage] && (
                  <div className="bg-[#0b1d3a] border border-white/10 relative w-full h-full">
                    <div className="h-full relative">
                      <YearbookPageImage
                    src={getSecureImageUrl(contentPages[currentPage].viewerUrl || contentPages[currentPage].imageUrl)}
                    srcSet={contentPages[currentPage].viewerSrcSet}
                    alt={contentPages[currentPage].title}
                    isPreviewBlurred={!!contentPages[currentPage].isPreviewBlurred}
                    className="w-full h-full object-contain bg-[#0b1d3a]"
                  />
                    </div>

                    {!isMobile && zoomLevel <= 100 && (
                      <div className="absolute inset-0 flex">
                        <div className="w-1/2 h-full z-10" onClick={handleLeftTouchArea} />
                        <div className="w-1/2 h-full z-10" onClick={handleRightTouchArea} />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      } else {
        // Landscape book spread - optimized for landscape photos
        return (
          <div className="flex justify-center items-center min-h-[60vh] sm:min-h-[70vh] relative">
            <div 
              ref={viewportRef}
              className="relative overflow-hidden rounded-xl border border-white/15 bg-slate-950/40 shadow-none w-full"
              style={{
                aspectRatio: spreadAspectRatioStr,
                maxWidth: spreadMaxWidth,
                touchAction: 'none',
                WebkitUserSelect: 'none',
                userSelect: 'none'
              }}
            >
              <div 
                className="flex gap-1 w-full h-full"
                style={{
                  transform: `scale(${zoomLevel / 100}) translate(var(--pan-x, 0px), var(--pan-y, 0px))`,
                  transformOrigin: 'center center',
                  cursor: zoomLevel > 100 ? (isPanning ? 'grabbing' : 'grab') : 'pointer',
                  touchAction: 'auto'
                }}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onTouchStart={handleTouchStart}
                onTouchMove={handleTouchMove}
                onTouchEnd={handleTouchEnd}
              onTouchCancel={handleTouchCancel}
              >
                {/* Left Page */}
                {contentPages[currentPage] && (
                  <div className="bg-[#0b1d3a] border-r border-white/10 relative flex-1"
                       style={{ aspectRatio: pageAspectRatioStr }}>
                    <div className="h-full relative">
                      <YearbookPageImage
                    src={getSecureImageUrl(contentPages[currentPage].viewerUrl || contentPages[currentPage].imageUrl)}
                    srcSet={contentPages[currentPage].viewerSrcSet}
                    alt={contentPages[currentPage].title}
                    isPreviewBlurred={!!contentPages[currentPage].isPreviewBlurred}
                    className="w-full h-full object-contain bg-[#0b1d3a]"
                  />
                    </div>

                    {!isMobile && zoomLevel <= 100 && (
                      <div className="absolute inset-0 z-10" onClick={handleLeftTouchArea} />
                    )}
                  </div>
                )}

                {/* Book spine/binding */}
                <div className="w-1 bg-white/10"></div>

                {/* Right Page */}
                {contentPages[currentPage + 1] && (
                  <div className="bg-[#0b1d3a] border-l border-white/10 relative flex-1"
                       style={{ aspectRatio: pageAspectRatioStr }}>
                    <div className="h-full relative">
                      <YearbookPageImage
                    src={getSecureImageUrl(contentPages[currentPage + 1].viewerUrl || contentPages[currentPage + 1].imageUrl)}
                    srcSet={contentPages[currentPage + 1].viewerSrcSet}
                    alt={contentPages[currentPage + 1].title}
                    isPreviewBlurred={!!contentPages[currentPage + 1].isPreviewBlurred}
                    className="w-full h-full object-contain bg-[#0b1d3a]"
                  />
                    </div>

                    {!isMobile && zoomLevel <= 100 && (
                      <div className="absolute inset-0 z-10" onClick={handleRightTouchArea} />
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      }
    }
  };

  return (
    <>

      <div className="min-h-screen overflow-hidden bg-[#07152f] text-white">
          {/* Preview Mode Banner */}
          {isPreviewMode && (
            <div className="bg-blue-600/15 border-b border-blue-400/20 text-blue-100 text-center py-2 px-4">
              <span className="font-medium">📋 Preview Mode</span> - This is how your yearbook will look to viewers after publishing
            </div>
          )}

          {/* Header */}
          <header className="relative border-b border-white/10 bg-[#0b1d3a]">
            <div className="mx-auto px-3 sm:px-5 lg:px-8 xl:px-12 2xl:px-16">
              <div className="flex justify-between items-center h-12 sm:h-16">
                <div className="flex items-center space-x-2 sm:space-x-4">
                  <div className="flex items-center space-x-2 sm:space-x-3 min-w-0 flex-1">
                    <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg border border-blue-400/20 bg-blue-500/10">
                      <BookOpen className="h-4 w-4 text-blue-300" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h1 className="text-sm sm:text-lg font-semibold text-white truncate">{yearbook?.title || `${year} Yearbook`}</h1>
                      <p className="truncate text-xs text-white/60 sm:text-sm">{school?.name || "School"}</p>
                    </div>
                  </div>
                </div>

                <div className="flex items-center space-x-1 sm:space-x-4 flex-shrink-0">
                  {hasContent && (yearbook as any)?.isPurchasePreview && (
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        onClick={handleAddPreviewToCart}
                        disabled={isPreviewAddingToCart || isPreviewAddedToCart}
                        size="sm"
                        className="h-8 bg-blue-600 px-2.5 text-xs text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60 sm:h-9 sm:px-3 sm:text-sm"
                        data-testid="button-preview-add-to-cart"
                        aria-label={isPreviewAddedToCart ? "Yearbook added to cart" : "Add Yearbook to cart"}
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <span className="inline-flex items-center sm:hidden">
                            <Plus className="h-3.5 w-3.5" />
                            <ShoppingCart className="h-3.5 w-3.5" />
                          </span>
                          <ShoppingCart className="hidden h-3.5 w-3.5 sm:inline" />
                          <span className="hidden sm:inline">
                            {isPreviewAddingToCart ? "Adding..." : "Add to cart"}
                          </span>
                        </span>
                      </Button>
                    </div>
                  )}
                  {hasContent && isPreviewMode && (
                    <>
                      <Button onClick={handleDownload} variant="outline" size="sm" className="text-white border-white/30 hover:bg-white/20 px-2 sm:px-3">
                        <Download className="h-3 w-3 sm:h-4 sm:w-4 mr-0 sm:mr-2" />
                        <span className="hidden sm:inline">Download</span>
                      </Button>
                      <Button onClick={handleShare} variant="outline" size="sm" className="text-white border-white/30 hover:bg-white/20 px-2 sm:px-3">
                        <Share2 className="h-3 w-3 sm:h-4 sm:w-4 mr-0 sm:mr-2" />
                        <span className="hidden sm:inline">Share</span>
                      </Button>
                    </>
                  )}
                  
                  {/* Notification Bell */}
                  {user && (
                    <div className="relative">
                      <Button 
                        variant="ghost" 
                        size="sm" 
                        onClick={() => { setShowNotifications((open) => !open); setShowHamburgerMenu(false); }}
                        className="relative text-white hover:bg-white/20"
                        data-testid="button-notifications"
                      >
                        <Bell className="h-5 w-5" />
                        {unreadNotificationCount > 0 && (
                          <span className="absolute -top-1 -right-1 bg-red-500 text-white text-xs rounded-full h-5 w-5 flex items-center justify-center">
                            {unreadNotificationCount}
                          </span>
                        )}
                      </Button>
                    </div>
                  )}
                  
                  {user && (
                    <span className="text-xs sm:text-sm font-medium text-white hidden xs:block">
                      <span className="hidden sm:inline">{user.fullName || "User"}</span>
                      <span className="sm:hidden">{user.fullName?.split(" ")[0] || "User"}</span>
                    </span>
                  )}
                  
                  {/* Hamburger Menu - Positioned independently */}
                  {user && (
                    <div className="relative">
                      <Button 
                        variant="ghost" 
                        size="sm" 
                        onClick={() => { setShowHamburgerMenu((open) => !open); setShowNotifications(false); }}
                        className="text-white hover:bg-white/10 p-2 bg-white/[0.05] rounded-lg border border-white/15 ml-3"
                        data-testid="button-hamburger-menu"
                      >
                        <Menu className="h-5 w-5" />
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </header>

          {user && (
            <NotificationCenter
              user={user}
              accountType={user?.userType === "school" ? "organization" : "user"}
              open={showNotifications}
              onOpenChange={setShowNotifications}
            />
          )}

          {/* Hamburger Menu Dropdown */}
          {showHamburgerMenu && user && (
            <div className="hamburger-dropdown fixed top-16 right-4 w-48 bg-[#0b1d3a] border border-white/15 rounded-xl shadow-none z-[999999]">
              <div className="py-1">
                <button
                  className="flex items-center w-full px-4 py-2 text-sm text-white hover:bg-white/10 transition-colors"
                  onClick={() => {
                    setShowHamburgerMenu(false);
                    setLocation("/");
                  }}
                  data-testid="menu-home"
                >
                  <Home className="h-4 w-4 mr-3" />
                  Dashboard
                </button>
                <button
                  className="flex items-center w-full px-4 py-2 text-sm text-white hover:bg-white/10 transition-colors"
                  onClick={() => {
                    setShowHamburgerMenu(false);
                    setLocation("/viewer-settings");
                  }}
                  data-testid="menu-settings"
                >
                  <Settings className="h-4 w-4 mr-3" />
                  Settings
                </button>
                <button
                  className="flex items-center w-full px-4 py-2 text-sm text-white hover:bg-white/10 transition-colors"
                  onClick={() => {
                    setShowHamburgerMenu(false);
                    setLocation("/cart");
                  }}
                  data-testid="menu-cart"
                >
                  <ShoppingCart className="h-4 w-4 mr-3" />
                  Cart
                </button>
                <button
                  className="flex items-center w-full px-4 py-2 text-sm hover:bg-red-500/40 transition-colors text-red-500"
                  onClick={() => {
                    setShowHamburgerMenu(false);
                    localStorage.removeItem("user");
                    setLocation("/");
                  }}
                  data-testid="menu-logout"
                >
                  <LogOut className="h-4 w-4 mr-3" />
                  Logout
                </button>
              </div>
            </div>
          )}

          <div className="w-full max-w-none mx-auto px-1 sm:px-4 lg:px-8 2xl:px-10 py-2 sm:py-6">
            {isMobile && isNavigationOpen && (
              <button type="button" aria-label="Close navigation menu" onClick={() => setIsNavigationOpen(false)} className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-[2px]" data-testid="navigation-backdrop" />
            )}
            <div className="grid grid-cols-1 lg:grid-cols-4 gap-2 sm:gap-6">
              {/* Left Column - Navigation */}
              {hasContent && (
                <div
                  className={isMobile
                    ? "fixed left-0 top-0 bottom-0 z-[100] w-[min(20rem,88vw)] pointer-events-none"
                    : "lg:col-span-1 order-2 lg:order-1"
                  }
                >
                  <div
                    className={isMobile
                      ? `relative h-full w-full transition-transform duration-300 ease-out ${isNavigationOpen ? "translate-x-0 pointer-events-auto" : "-translate-x-full pointer-events-none"}`
                      : ""
                    }
                  >
                  <Card className={isMobile
                    ? "w-full h-full min-h-0 overflow-y-auto overscroll-contain !rounded-none !bg-[#0b1d3a] border-r border-white/10 shadow-none pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
                    : "sticky top-3 lg:top-6 lg:h-[calc(100vh-3rem)] lg:flex lg:flex-col bg-slate-950/40 border border-white/15 shadow-none"
                  }>
                    <CardContent className="p-4 sm:p-4 lg:flex lg:h-full lg:min-h-0 lg:flex-col">
                      <div className="mb-4 flex items-center justify-between">
                        <h3 className="font-semibold text-white text-base">Navigation</h3>
                        {isMobile && <Button type="button" variant="ghost" size="icon" onClick={() => setIsNavigationOpen(false)} className="h-9 w-9 text-white hover:bg-white/10" aria-label="Close navigation"><X className="h-5 w-5" /></Button>}
                      </div>
                      
                      {/* Page Controls */}
                      <div className="space-y-3 sm:space-y-4 mb-4 sm:mb-6">
                        {!isMobile && (
                          <div className="flex items-center space-x-1 sm:space-x-2">
                            <Button
                              onClick={handleZoomOut}
                              variant="outline"
                              size="sm"
                              disabled={zoomLevel <= 100}
                              className="px-2 sm:px-3 border-white/15 bg-white/[0.05] text-white hover:bg-white/10 hover:text-white disabled:opacity-40">
                              <ZoomOut className="h-3 w-3 sm:h-4 sm:w-4" />
                            </Button>
                            <span className="text-xs sm:text-sm font-medium flex-1 text-center text-white">{zoomLevel}%</span>
                            <Button
                              onClick={handleZoomIn}
                              variant="outline"
                              size="sm"
                              disabled={zoomLevel >= 500}
                              className="px-2 sm:px-3 border-white/15 bg-white/[0.05] text-white hover:bg-white/10 hover:text-white disabled:opacity-40">
                              <ZoomIn className="h-3 w-3 sm:h-4 sm:w-4" />
                            </Button>
                          </div>
                        )}

                        <div className="flex items-center justify-between space-x-2 py-2 px-3 bg-blue-600/15 rounded-lg border border-blue-400/20">
                          <Label htmlFor="page-view-toggle" className="text-xs sm:text-sm text-white cursor-pointer flex items-center gap-2">
                            <BookOpen className="h-4 w-4" />
                            <span>{isSpreadView ? 'Two page view' : 'One page view'}</span>
                          </Label>
                          <Switch
                            id="page-view-toggle"
                            checked={isSpreadView}
                            onCheckedChange={(checked) => {
                               setIsSpreadView(checked);
                               setIsNavigationOpen(false);
                             }}
                            data-testid="toggle-page-view"
                          />
                        </div>

                        
                      </div>

                      {/* Table of Contents */}
                      <div className="lg:flex lg:min-h-0 lg:flex-1 lg:flex-col">
                        <h4 className="font-medium text-white mb-3 shrink-0">Table of Contents</h4>
                        <div className="toc-scroll-container min-h-0 space-y-1 overflow-y-auto overscroll-contain pr-1 touch-pan-y lg:flex-1" tabIndex={0} aria-label="Table of Contents">
                          {/* Front Cover (always first) */}
                          {frontCover && (
                            <button
                              onClick={() => { setViewMode('cover'); setCurrentPage(0); setIsNavigationOpen(false); }}
                              className="w-full text-left px-3 py-2 text-sm bg-white/[0.04] border border-white/10 cursor-pointer transition-colors hover:bg-blue-600/15 hover:border-blue-400/30 text-white rounded-lg"
                              data-testid="toc-item-front-cover"
                            >
                              <div className="flex justify-between">
                                <span className="truncate">Front Cover</span>
                                <span className="text-xs ml-2">Cover</span>
                              </div>
                            </button>
                          )}
                          
                          {/* Custom Table of Contents */}
                          {tableOfContents.map((item, index) => (
                            <button
                              key={index}
                              onClick={() => { goToPage(item.pageNumber); setIsNavigationOpen(false); }}
                              className="w-full text-left px-3 py-2 text-sm bg-white/[0.04] border border-white/10 cursor-pointer transition-colors hover:bg-blue-600/15 hover:border-blue-400/30 text-white rounded-lg"
                              data-testid={`toc-item-${index}`}
                            >
                              <div className="flex justify-between">
                                <span className="truncate">{item.title}</span>
                                <span className="text-xs ml-2">{item.pageNumber}</span>
                              </div>
                            </button>
                          ))}
                          
                          {/* Back Cover (always last) */}
                          {backCover && (
                            <button
                              onClick={() => { setViewMode('back'); setCurrentPage(totalPages - 1); setIsNavigationOpen(false); }}
                              className="w-full text-left px-3 py-2 text-sm bg-white/[0.04] border border-white/10 cursor-pointer transition-colors hover:bg-blue-600/15 hover:border-blue-400/30 text-white rounded-lg"
                              data-testid="toc-item-back-cover"
                            >
                              <div className="flex justify-between">
                                <span className="truncate">Back Cover</span>
                                <span className="text-xs ml-2">Back</span>
                              </div>
                            </button>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                  </div>

                  {isMobile && (
                    <button
                      type="button"
                      onClick={() => setIsNavigationOpen((open) => !open)}
                      className={`pointer-events-auto absolute top-1/2 ${isNavigationOpen ? "left-full" : "left-0"} flex h-14 w-9 -translate-y-1/2 items-center justify-center rounded-r-lg border border-l-0 border-white/15 bg-[#0b1d3a] text-white shadow-lg transition-colors hover:bg-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-400/60`}
                      aria-label={isNavigationOpen ? "Close navigation menu" : "Open navigation menu"}
                      data-testid={isNavigationOpen ? "button-close-navigation" : "button-open-navigation"}
                    >
                      {isNavigationOpen ? (
                        <ChevronLeft className="h-5 w-5" />
                      ) : (
                        <ArrowRight className="h-5 w-5" />
                      )}
                    </button>
                  )}
                </div>
              )}

              {/* Right Column - PDF Viewer */}
              <div className={hasContent && !isMobile ? "lg:col-span-3 order-1 lg:order-2" : "lg:col-span-4 order-1"}>
                <Card
                  className="bg-slate-950/40 border border-white/15 shadow-none">
                  <div className="border-b border-white/10 p-2.5 sm:p-4">
                    <Button
                      onClick={handleReturnToSchoolPage}
                      variant="ghost"
                      size="sm"
                      className="border border-white/15 bg-white/[0.05] text-white hover:bg-white/10 hover:text-white"
                      data-testid="button-return-to-school-page"
                    >
                      <ArrowLeft className="h-3 w-3 sm:h-4 sm:w-4 mr-2" />
                      Return
                    </Button>
                  </div>
                  <CardContent className="p-1.5 sm:p-4">
                    <div
                      ref={pageTurnFrameRef}
                      className="yearbook-page-turn"
                      data-direction={pageTurnDirection}
                    >
                      {renderPageView()}
                    </div>
                    {renderPageSelector()}
                  </CardContent>
                </Card>
              </div>
            </div>
          </div>
      </div>
    </>
  );
}