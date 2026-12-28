import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useAnimatedDropdown } from "@/hooks/use-animated-dropdown";
import { useRoute, useLocation } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { NotificationCenter } from "@/components/NotificationCenter";
import LoadingSplash from "@/components/LoadingSplash";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { createImageThumbnailUrl, getSecureImageUrl } from "@/lib/secure-image";
import { formatNGN } from "@/lib/utils";
import { ArrowLeft, Upload, Plus, Trash2, Settings, Eye, BookOpen, FileText, Layers, Send as Publish, ChevronUp, ChevronDown, ChevronLeft, ChevronRight, Edit, Menu, ShoppingCart, LogOut, Home, Undo2, GripVertical, Wallet, Check, X, AlertCircle, Bell, ScanLine } from "lucide-react";
import type { Notification } from "@shared/schema";
import { BETA_VERSION } from "@shared/constants";
import {
  DndContext,
  closestCenter,
  pointerWithin,
  type CollisionDetection,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
  DragStartEvent,
  MeasuringStrategy,
  useDroppable,
} from '@dnd-kit/core';
import {
  arrayMove,
  defaultAnimateLayoutChanges,
  SortableContext,
  sortableKeyboardCoordinates,
  rectSortingStrategy,
} from '@dnd-kit/sortable';
import {
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';


// Navigation utility import - placed after other imports
const navigateToSchoolDashboardYears = (setLocation: any) => {
  setLocation("/yearbooks");
};

const getYearbookUploadAuthHeader = (): string | null => {
  try {
    const authToken = localStorage.getItem("authToken");
    return authToken ? `Bearer ${authToken}` : null;
  } catch {
    return null;
  }
};

const MOBILE_DELETE_DROP_ZONE_ID = 'mobile-delete-drop-zone';

const collisionDetectionStrategy: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  const deleteZoneCollision = pointerCollisions.find(
    ({ id }) => id === MOBILE_DELETE_DROP_ZONE_ID,
  );

  if (deleteZoneCollision) {
    return [deleteZoneCollision];
  }

  // Never let closestCenter select the delete zone when the pointer is
  // outside its actual bounds. Deletion must require a real pointer overlap.
  return closestCenter({
    ...args,
    droppableContainers: args.droppableContainers.filter(
      ({ id }) => id !== MOBILE_DELETE_DROP_ZONE_ID,
    ),
  });
};

interface User {
  id: string;
  username: string;
  userType: "school" | "viewer" | "student";
  fullName: string;
  schoolId?: string;
}

interface School {
  id: string;
  name: string;
  yearFounded: number;
}

interface YearbookPage {
  id: string;
  yearbookId: string;
  pageNumber: number;
  title: string;
  imageUrl: string;
  thumbnailUrl?: string;
  pageType: "front_cover" | "back_cover" | "content";
  status: "published" | "draft" | "draft_deleted";
  pdfUploadBatchId?: string;
  createdAt: Date;
}

interface TableOfContentsItem {
  id: string;
  yearbookId: string;
  title: string;
  pageNumber: number;
  createdAt: Date;
}

interface Yearbook {
  id: string;
  schoolId: string;
  year: number;
  title: string;
  isPublished: boolean;
  isInitialized?: boolean; // Tracks if yearbook setup (orientation and upload type) has been completed
  isFree?: boolean; // Whether yearbook is free for all viewers
  freePreviewPages?: number;
  frontCoverUrl?: string;
  backCoverUrl?: string;
  orientation?: string | null; // legacy field, kept for backward compat
  uploadType?: string | null; // 'image', 'pdf', null (not selected)
  detectedAspectRatio?: string | null; // Auto-detected float ratio (width/height) from first upload, e.g. "0.7500"
  price?: string; // Yearbook price as string (e.g., "14.99")
  hasUnsavedDrafts?: boolean; // Track if there are unsaved draft changes
  pages: YearbookPage[];
  tableOfContents: TableOfContentsItem[];
  createdAt: Date;
  publishedAt?: Date;
}

export default function YearbookManage() {
  const [, params] = useRoute("/yearbook-manage/:year");
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  
  // Drag and drop state
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [isPortraitViewport, setIsPortraitViewport] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(orientation: portrait)").matches
  );
  
  useEffect(() => {
    const portraitQuery = window.matchMedia("(orientation: portrait)");
    const handleOrientationChange = (event: MediaQueryListEvent) => {
      setIsPortraitViewport(event.matches);
    };

    setIsPortraitViewport(portraitQuery.matches);
    portraitQuery.addEventListener("change", handleOrientationChange);

    return () => portraitQuery.removeEventListener("change", handleOrientationChange);
  }, []);

  // Manual page assignment state
  const [editingPageId, setEditingPageId] = useState<string | null>(null);
  const [tempPageNumber, setTempPageNumber] = useState<number>(0);
  
  // Autoscroll state
  const previewThumbsRef = useRef<HTMLDivElement>(null);
  // Keep the hovered sortable ID out of React state. Drag-over events fire for
  // every pointer movement; only the mobile delete-zone state needs a rerender.
  const overIdRef = useRef<string | null>(null);
  const [isOverDeleteZone, setIsOverDeleteZone] = useState(false);
  
  // Set up sensors for drag and drop with enhanced responsiveness
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 8, // Minimum drag distance to activate (prevents accidental drags)
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  // Measure droppable cards once before a drag instead of on every render.
  // Continuous measurement becomes increasingly expensive as the page count grows.
  const measuringConfig = useMemo(() => ({
    droppable: {
      // Capture the page layout once before dragging; avoid continuous
      // measurement while the finger moves.
      strategy: MeasuringStrategy.BeforeDragging,
    },
  }), []);

  const autoScrollConfig = useMemo(() => ({
    enabled: true,
    threshold: { x: 0.14, y: 0.14 },
    acceleration: 5,
  }), []);
  

  const year = params?.year;
  const searchParams = new URLSearchParams(window.location.search);
  const schoolIdFromUrl = searchParams.get("school");
  const yearbookIdFromUrl = searchParams.get("yearbook");
  
  const [user, setUser] = useState<User | null>(() => {
    try {
      const storedUser = localStorage.getItem("user");
      return storedUser ? JSON.parse(storedUser) as User : null;
    } catch {
      return null;
    }
  });
  const [showUploadDialog, setShowUploadDialog] = useState(false);
  const [showTOCDialog, setShowTOCDialog] = useState(false);
  const [selectedPageType, setSelectedPageType] = useState<"front_cover" | "back_cover" | "content">("content");
  const [uploadingFiles, setUploadingFiles] = useState<File[]>([]);
  const [uploadPreviewUrls, setUploadPreviewUrls] = useState<Map<File, string>>(new Map());

  useEffect(() => {
    const nextPreviewUrls = new Map<File, string>();
    uploadingFiles.forEach(file => {
      if (file.type.startsWith('image/')) {
        nextPreviewUrls.set(file, URL.createObjectURL(file));
      }
    });
    setUploadPreviewUrls(nextPreviewUrls);

    return () => {
      nextPreviewUrls.forEach(url => URL.revokeObjectURL(url));
    };
  }, [uploadingFiles]);
  const [uploadProgress, setUploadProgress] = useState<{
    isProcessingPDF: boolean;
    currentFile: string;
    totalFiles: number;
    currentFileIndex: number;
    pdfPageCount?: number;
  }>({
    isProcessingPDF: false,
    currentFile: "",
    totalFiles: 0,
    currentFileIndex: 0
  });
  
  // Enhanced upload progress tracking per file
  const [fileUploadProgress, setFileUploadProgress] = useState<Map<string, {
    file: File;
    progress: number;
    status: 'pending' | 'uploading' | 'completed' | 'failed';
    error?: string;
  }>>(new Map());
  
  const [isUploading, setIsUploading] = useState(false);
  const activeUploadXhrRef = useRef<XMLHttpRequest | null>(null);
  const activeUploadFileIdRef = useRef<string | null>(null);
  const uploadCancelledRef = useRef(false);
  const cancelledUploadIdsRef = useRef<Set<string>>(new Set());
  const uploadedPageIdsRef = useRef<Set<string>>(new Set());
  const [newTOCItem, setNewTOCItem] = useState({
    title: "",
    pageNumber: null as number | null
  });

  const allSelectedFilesUploaded =
    uploadingFiles.length > 0 &&
    fileUploadProgress.size === uploadingFiles.length &&
    Array.from(fileUploadProgress.values()).every(file => file.status === "completed");

  const hasFailedUploads = Array.from(fileUploadProgress.values()).some(file => file.status === "failed");
  
  // Setup state for when yearbook record doesn't exist yet (beta unlock recovery)

  // Settings dialog — aspect ratio selection
  const [settingsAspectRatio, setSettingsAspectRatio] = useState<string | null>(null);
  const [customWidth, setCustomWidth] = useState<string>('');
  const [customHeight, setCustomHeight] = useState<string>('');
  const [customModeActive, setCustomModeActive] = useState<boolean>(false);

  const PRESET_RATIOS = ['3/4', '9/16', '1/1', '4/3', '16/9'] as const;
  const isCustomRatio = (r: string | null): boolean =>
    !!r && !(PRESET_RATIOS as readonly string[]).includes(r);

  
  // Track unsaved changes (only for published yearbooks)
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [pendingTOCItems, setPendingTOCItems] = useState<any[]>([]);
  const [pendingPageUploads, setPendingPageUploads] = useState<any[]>([]);
  
  // Hamburger menu state
  const [showHamburgerMenu, setShowHamburgerMenu] = useAnimatedDropdown("hamburger");
  
  // Notification state
  const [showNotifications, setShowNotifications] = useAnimatedDropdown("notification");
  
  // TOC editing state
  const [editingTOCId, setEditingTOCId] = useState<string | null>(null);
  const [editingTOCData, setEditingTOCData] = useState({
    title: "",
    pageNumber: 1
  });
  
  // Price management state
  const [isEditingPrice, setIsEditingPrice] = useState(false);
  const [priceInput, setPriceInput] = useState("");
  const [showPriceConfirmDialog, setShowPriceConfirmDialog] = useState(false);
  const [showDeleteAllPagesDialog, setShowDeleteAllPagesDialog] = useState(false);
  
  // PDF deletion confirmation state
  const [showDeletePdfDialog, setShowDeletePdfDialog] = useState(false);
  const [showDiscardDialog, setShowDiscardDialog] = useState(false);
  const [pdfBatchIdToDelete, setPdfBatchIdToDelete] = useState<string | null>(null);
  const [deletePassword, setDeletePassword] = useState("");
  
  // Auto-save state
  const [lastAutoSaved, setLastAutoSaved] = useState<Date | null>(null);
  const [isAutoSaving, setIsAutoSaving] = useState(false);
  const [pendingPublishedEdits, setPendingPublishedEdits] = useState<{
    pageOrder: Array<{ pageId: string; pageNumber: number }>;
    tocOperations: Array<any>;
    price?: string;
  }>({ pageOrder: [], tocOperations: [] });
  const [pendingPrice, setPendingPrice] = useState<string | null>(null);
  const [autoSaveRetryCount, setAutoSaveRetryCount] = useState(0);
  const autoSaveDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSaveMaxWaitRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPublishedEditsRef = useRef(pendingPublishedEdits);
  pendingPublishedEditsRef.current = pendingPublishedEdits;

  const queuePageOrderUpdates = (updates: Array<{ pageId: string; pageNumber: number }>) => {
    if (!updates.length) return;
    setPendingPublishedEdits(current => {
      const merged = new Map(current.pageOrder.map(item => [item.pageId, item.pageNumber]));
      updates.forEach(item => merged.set(item.pageId, item.pageNumber));
      return {
        ...current,
        pageOrder: Array.from(merged, ([pageId, pageNumber]) => ({ pageId, pageNumber })),
      };
    });
    const updatesById = new Map(updates.map(item => [item.pageId, item.pageNumber]));
    queryClient.setQueryData<Yearbook>(yearbookQueryKey, old => old ? ({
      ...old,
      pages: old.pages.map(page => {
        const pageNumber = updatesById.get(page.id);
        return pageNumber === undefined ? page : { ...page, pageNumber };
      }),
    }) : old);
    setHasUnsavedChanges(true);
  };
  
  // Settings dialog state
  const [showSettingsDialog, setShowSettingsDialog] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [isFreeYearbook, setIsFreeYearbook] = useState(false);
  const [freePreviewPages, setFreePreviewPages] = useState(2);
  const [pendingUploadType, setPendingUploadType] = useState<string | null>(null);
  const [showUploadTypeConfirm, setShowUploadTypeConfirm] = useState(false);
  const [publisherAgreement, setPublisherAgreement] = useState<any>(null);
  const [showPublishConfirmDialog, setShowPublishConfirmDialog] = useState(false);
  const [hasConfirmedPublishLimits, setHasConfirmedPublishLimits] = useState(false);
  const [showPublisherAgreementDialog, setShowPublisherAgreementDialog] = useState(false);
  const [isAcceptingPublisherAgreement, setIsAcceptingPublisherAgreement] = useState(false);

  // Live preview state
  const [previewCurrentIndex, setPreviewCurrentIndex] = useState(0);

  useEffect(() => {
    const container = previewThumbsRef.current;
    if (!container) return;
    const activeThumb = container.children[previewCurrentIndex] as HTMLElement;
    if (!activeThumb) return;
    const containerCenter = container.offsetWidth / 2;
    const thumbCenter = activeThumb.offsetLeft + activeThumb.offsetWidth / 2;
    container.scrollTo({ left: thumbCenter - containerCenter, behavior: 'smooth' });
  }, [previewCurrentIndex]);

  useEffect(() => {
    try {
      const userData = localStorage.getItem("user");
      if (!userData) {
        setUser(null);
        setLocation("/");
        return;
      }

      const parsedUser = JSON.parse(userData) as User;
      if (!parsedUser?.id) {
        setUser(null);
        setLocation("/");
        return;
      }

      setUser(parsedUser);
    } catch {
      setUser(null);
      setLocation("/");
    }
  }, [setLocation]);

  const schoolId = user?.schoolId || schoolIdFromUrl || null;
  
  // Add beforeunload warning when uploading or has unsaved changes
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isUploading || hasUnsavedChanges) {
        e.preventDefault();
        const message = isUploading 
          ? 'Your uploads are still in progress. Are you sure you want to leave?'
          : 'You have unsaved changes. Are you sure you want to leave this page?';
        e.returnValue = message;
        return e.returnValue;
      }
    };
    
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isUploading, hasUnsavedChanges]);

  const handleBackNavigation = () => {
    // Navigate specifically to school dashboard with years tab active
    navigateToSchoolDashboardYears(setLocation);
  };

  // Fetch school data
  const { data: school } = useQuery<School>({
    queryKey: ["/api/schools", schoolId],
    enabled: !!schoolId,
  });

  // Fetch notifications (school users don't get alumni notifications)
  const { data: notifications = [] } = useQuery<Notification[]>({
    queryKey: ['/api/notifications', user?.id],
    enabled: !!user && user?.userType !== "viewer",
    refetchInterval: 30000,
  });

  const unreadNotificationCount = notifications.filter(n => !n.isRead).length;

  // Notification mutations
  const markNotificationReadMutation = useMutation({
    mutationFn: async (notificationId: string) => {
      await apiRequest("PATCH", `/api/notifications/${notificationId}/read`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/notifications', user?.id] });
    },
  });

  const clearAllNotificationsMutation = useMutation({
    mutationFn: async () => {
      if (!user?.id) return;
      await apiRequest("DELETE", `/api/notifications/user/${user.id}/clear-all`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/notifications', user?.id] });
      toast({
        className: "bg-blue-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "All notifications cleared",
        description: "Your notification history has been cleared.",
      });
    },
  });

  const handleMarkNotificationRead = (notificationId: string) => {
    markNotificationReadMutation.mutate(notificationId);
  };

  const handleClearAllNotifications = () => {
    clearAllNotificationsMutation.mutate();
  };

  // Helper function to format relative time
  const formatRelativeTime = (date: Date | null | undefined): string => {
    if (!date) return '';
    
    const now = new Date();
    const diffMs = now.getTime() - new Date(date).getTime();
    const diffSeconds = Math.floor(diffMs / 1000);
    const diffMinutes = Math.floor(diffSeconds / 60);
    const diffHours = Math.floor(diffMinutes / 60);
    const diffDays = Math.floor(diffHours / 24);
    
    if (diffSeconds < 60) return 'Just now';
    if (diffMinutes < 60) return `${diffMinutes} minute${diffMinutes > 1 ? 's' : ''} ago`;
    if (diffHours < 24) return `${diffHours} hour${diffHours > 1 ? 's' : ''} ago`;
    if (diffDays < 7) return `${diffDays} day${diffDays > 1 ? 's' : ''} ago`;
    
    return new Date(date).toLocaleDateString();
  };

  // Fetch yearbook data
  const yearbookQueryKey = ["/api/yearbooks", schoolId, year, yearbookIdFromUrl, user?.id] as const;
  const { data: yearbook, isLoading, error: yearbookError } = useQuery<Yearbook>({
    queryKey: yearbookQueryKey,
    enabled: !!schoolId && !!year,
    queryFn: async () => {
      const queryParams = new URLSearchParams();
      if (user?.id) queryParams.set("userId", user.id);
      if (yearbookIdFromUrl) queryParams.set("yearbookId", yearbookIdFromUrl);
      const queryString = queryParams.toString();
      const res = await fetch(`/api/yearbooks/${schoolId}/${year}${queryString ? `?${queryString}` : ""}`);
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        const loadError = new Error(
          typeof errorData?.message === "string"
            ? errorData.message
            : `Failed to load yearbook (HTTP ${res.status}).`
        ) as Error & { status?: number };
        loadError.status = res.status;
        throw loadError;
      }
      return res.json();
    },
    retry: false, // Don't retry failed requests to avoid cache issues
    refetchOnWindowFocus: false, // Prevent unnecessary refetches
  });

  // Build the sortable grid once per page-list change. The previous inline IIFEs
  // filtered, mapped, and sorted the complete list twice on every render.
  const contentPageItems = useMemo(() => {
    const publishedPages = (yearbook?.pages ?? [])
      .filter((page) => page.pageType === "content" && page.status !== "draft_deleted")
      .map((page) => ({
        type: "published" as const,
        data: page,
        pageNumber: page.pageNumber,
        id: page.id,
      }));
    const pendingPages = pendingPageUploads
      .filter((page) => page.pageType === "content")
      .map((page) => ({
        type: "pending" as const,
        data: page,
        pageNumber: page.pageNumber,
        id: page.tempId,
      }));

    return [...publishedPages, ...pendingPages]
      .sort((a, b) => a.pageNumber - b.pageNumber)
      .map((item, index) => ({
        ...item,
        data: { ...item.data, pageNumber: index + 1 },
      }));
  }, [yearbook?.pages, pendingPageUploads]);

  const contentPageIds = useMemo(
    () => contentPageItems.map((item) => item.id),
    [contentPageItems]
  );


  const getCoverImageUrl = (pageType: "front_cover" | "back_cover"): string | null => {
    const coverPage = yearbook?.pages?.find(
      (page) => page.pageType === pageType && page.status !== "draft_deleted" && !!page.imageUrl
    );

    if (coverPage?.imageUrl) return coverPage.imageUrl;
    return pageType === "front_cover" ? yearbook?.frontCoverUrl || null : yearbook?.backCoverUrl || null;
  };

  const loadImageDimensions = (imageUrl: string): Promise<{ width: number; height: number } | null> =>
    new Promise((resolve) => {
      const image = new Image();
      const timeoutId = window.setTimeout(() => resolve(null), 5000);

      image.onload = () => {
        window.clearTimeout(timeoutId);
        const width = image.naturalWidth || image.width;
        const height = image.naturalHeight || image.height;
        resolve(width > 0 && height > 0 ? { width, height } : null);
      };
      image.onerror = () => {
        window.clearTimeout(timeoutId);
        resolve(null);
      };
      image.crossOrigin = "anonymous";
      image.src = getSecureImageUrl(imageUrl) || imageUrl;
    });

  const handleDetectRatio = async () => {
    const imageUrl = getCoverImageUrl("front_cover") || getCoverImageUrl("back_cover");

    if (!imageUrl) {
      window.alert("Neither the front nor back cover was uploaded.");
      return;
    }

    const dimensions = await loadImageDimensions(imageUrl);
    if (!dimensions) {
      window.alert("Unable to detect the cover resolution. Please check that the cover image is available and try again.");
      return;
    }

    const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
    const divisor = gcd(dimensions.width, dimensions.height);
    const ratio = String(dimensions.width / divisor) + "/" + String(dimensions.height / divisor);

    setSettingsAspectRatio(ratio);
    if (isCustomRatio(ratio)) {
      setCustomModeActive(true);
      setCustomWidth(String(dimensions.width));
      setCustomHeight(String(dimensions.height));
    } else {
      setCustomModeActive(false);
      setCustomWidth('');
      setCustomHeight('');
    }
  };
  // Initialize price input when yearbook loads
  useEffect(() => {
    if (yearbook?.price) {
      setPriceInput(Number(yearbook.price).toFixed(2));
    }
  }, [yearbook?.price]);

  // Sync settingsAspectRatio with loaded yearbook data
  useEffect(() => {
    if (yearbook?.detectedAspectRatio !== undefined) {
      const r = yearbook.detectedAspectRatio || null;
      setSettingsAspectRatio(r);
      if (r && isCustomRatio(r)) {
        const parts = r.split('/');
        if (parts.length === 2) {
          setCustomWidth(parts[0]);
          setCustomHeight(parts[1]);
          setCustomModeActive(true);
        }
      } else {
        setCustomModeActive(false);
      }
    }
  }, [yearbook?.detectedAspectRatio]);

  // Draft pages are the source of truth when the backend flag is stale or omitted.
  const hasDraftPages = useMemo(
    () => yearbook?.pages?.some(page => page.status === "draft" || page.status === "draft_deleted") ?? false,
    [yearbook?.pages]
  );

  // Sync frontend unsaved changes state with both the backend flag and page statuses.
  useEffect(() => {
    const hasDraftState = Boolean(
      yearbook?.hasUnsavedDrafts || (yearbook?.isPublished && hasDraftPages)
    );

    if (hasDraftState && !hasUnsavedChanges) {
      setHasUnsavedChanges(true);
    } else if (
      !hasDraftState &&
      hasUnsavedChanges &&
      pendingPageUploads.length === 0 &&
      pendingTOCItems.length === 0 &&
      pendingPublishedEdits.pageOrder.length === 0 &&
      pendingPublishedEdits.tocOperations.length === 0 &&
      !pendingPublishedEdits.price
    ) {
      setHasUnsavedChanges(false);
    }
  }, [
    yearbook?.hasUnsavedDrafts,
    yearbook?.isPublished,
    hasDraftPages,
    hasUnsavedChanges,
    pendingPageUploads.length,
    pendingTOCItems.length,
    pendingPublishedEdits
  ]);

  // Sync free status with yearbook data
  useEffect(() => {
    if (yearbook?.isFree !== undefined) {
      setIsFreeYearbook(yearbook.isFree);
    }
    if (yearbook?.freePreviewPages !== undefined) {
      setFreePreviewPages(Math.max(1, Math.min(2, Number(yearbook.freePreviewPages))));
    }
  }, [yearbook?.isFree, yearbook?.freePreviewPages]);

  // Fetch price history
  const { data: priceHistory = [] } = useQuery({
    queryKey: ["/api/yearbooks", yearbook?.id, "price-history"],
    enabled: !!yearbook?.id,
    queryFn: async () => {
      const res = await fetch(`/api/yearbooks/${yearbook?.id}/price-history`);
      if (!res.ok) return [];
      return res.json();
    },
  });

  // Published prices are queued with other edits and committed by the debounced batch.
  const updatePriceMutation = useMutation({
    mutationFn: async ({ yearbookId, price }: { yearbookId: string; price: string }) => {
      if (yearbook?.isPublished) {
        setPendingPublishedEdits(current => ({ ...current, price }));
        setPendingPrice(price);
        setHasUnsavedChanges(true);
        return { queued: true };
      }
      return apiRequest("PATCH", `/api/yearbooks/${yearbookId}/price`, { price, userId: user?.id });
    },
    onSuccess: (result: any) => {
      setIsEditingPrice(false);
      if (result?.queued) return;
      queryClient.invalidateQueries({ queryKey: ["/api/yearbooks", schoolId, year] });
      queryClient.invalidateQueries({ queryKey: ["/api/yearbooks", yearbook?.id, "price-history"] });
      queryClient.invalidateQueries({ queryKey: ["/api/yearbooks", yearbook?.id, "can-increase-price"] });
      toast({
        className: "bg-blue-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Price updated successfully",
        description: `Yearbook price is now ${formatNGN(Number(priceInput))}`,
      });
    },
    onError: (error: any) => {
      toast({
        className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Failed to update price",
        description: error.message || "Please try again",
        variant: "destructive",
      });
    },
  });

  // Update free status mutation
  const updateFreeStatusMutation = useMutation({
    mutationFn: async ({ yearbookId, isFree }: { yearbookId: string; isFree: boolean }) => {
      const response = await apiRequest("PATCH", `/api/yearbooks/${yearbookId}/free-status`, {
        isFree,
      });
      return response.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/yearbooks", schoolId, year] });
      toast({ 
        className: "bg-green-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Setting updated",
        description: data.isFree ? "This yearbook is now accessible to all logged-in users without payment." : "This yearbook will now require purchase to view.",
      });
    },
    onError: (error: any) => {
      toast({
        className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Failed to update setting",
        description: error.message || "Please try again",
        variant: "destructive",
      });
      setIsFreeYearbook(!isFreeYearbook);
    },
  });

  // Upload page mutation
  const uploadPageMutation = useMutation({
    mutationFn: async ({ file, pageType, title, yearbookId }: { file: File; pageType: string; title: string; yearbookId: string }) => {
      if (yearbook?.isPublished) {
        throw new Error("Published Yearbooks are locked. You can only rearrange pages and edit the table of contents.");
      }
      const uploadFile = await prepareYearbookImageForUpload(file);
      // Set progress for PDF processing
      if (file.type === 'application/pdf') {
        setUploadProgress(prev => ({ 
          ...prev, 
          isProcessingPDF: true, 
          currentFile: file.name 
        }));
      }
      
      // For covers, always upload immediately to enable replacement, even for published yearbooks
      if (pageType === "front_cover" || pageType === "back_cover") {
        const formData = new FormData();
        formData.append("file", uploadFile, uploadFile.name);
        formData.append("pageType", pageType);
        formData.append("title", title);
        
        const authHeader = getYearbookUploadAuthHeader();
        if (!authHeader) throw new Error("Authentication required. Please sign in again.");
        const response = await fetch(`/api/yearbooks/${yearbookId}/upload-page`, {
          method: "POST",
          headers: { Authorization: authHeader },
          body: formData,
        });
        
        if (!response.ok) {
          const errorData = await response.json().catch(() => ({}));
          if (file.type === 'application/pdf') {
            throw new Error(errorData.message || "PDF processing failed. Please ensure the PDF is not password-protected and contains valid pages.");
          }
          throw new Error(errorData.message || "Upload failed");
        }
        
        const result = await response.json();
        
        // Reset PDF processing state
        if (file.type === 'application/pdf') {
          setUploadProgress(prev => ({ ...prev, isProcessingPDF: false }));
        }
        
        return result;
      }
      
      // For PDF upload type, always upload immediately (live changes)
      // For image upload type with published yearbook, queue for "Save Changes"
      if (yearbook?.isPublished && yearbook?.uploadType !== 'pdf') {
        // Create a local URL for immediate preview
        const tempId = Date.now();
        const tempUrl = URL.createObjectURL(file);
        setPendingPageUploads(prev => [...prev, { 
          file, 
          pageType, 
          title, 
          tempId,
          tempUrl, // Keep the original for full preview.
          thumbnailUrl: tempUrl,
          pageNumber: pageType === "content" ? (yearbook?.pages?.filter(p => p.pageType === "content")?.length || 0) + prev.filter(p => p.pageType === "content").length + 1 : 0
        }]);
        createPendingPageThumbnail(file, tempId);
        setHasUnsavedChanges(true);
        return Promise.resolve({ tempId: Date.now() });
      }
      
      // For unpublished yearbooks, upload immediately
      const formData = new FormData();
      formData.append("file", uploadFile, uploadFile.name);
      formData.append("pageType", pageType);
      formData.append("title", title);
      
      const authHeader = getYearbookUploadAuthHeader();
      if (!authHeader) throw new Error("Authentication required. Please sign in again.");
      const response = await fetch(`/api/yearbooks/${yearbookId}/upload-page`, {
        method: "POST",
        headers: { Authorization: authHeader },
        body: formData,
      });
      
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        
        // Check for specific PDF_ALREADY_EXISTS error
        if (errorData.error === "PDF_ALREADY_EXISTS") {
          throw new Error(errorData.message || "A PDF has already been uploaded. Please delete existing pages first.");
        }
        
        if (file.type === 'application/pdf') {
          throw new Error(errorData.message || "PDF processing failed. Please ensure the PDF is not password-protected and contains valid pages.");
        }
        
        throw new Error(errorData.message || "Upload failed");
      }
      return response.json();
    },
    onSuccess: (data, variables) => {
      // Always refresh UI when covers are uploaded (since they upload immediately)
      // For content pages, only refresh for unpublished yearbooks
      const isCover = variables.pageType === "front_cover" || variables.pageType === "back_cover";
      if (isCover || !yearbook?.isPublished) {
        queryClient.invalidateQueries({ queryKey: yearbookQueryKey });
      }
      
      // Reset PDF processing state
      setUploadProgress({
        isProcessingPDF: false,
        currentFile: "",
        totalFiles: 0,
        currentFileIndex: 0
      });
      
      // Check if it was a PDF that got processed into multiple pages
      if (variables.file?.type === 'application/pdf' && data?.pagesCreated) {
        toast({ 
          className: "bg-blue-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
          title: "PDF uploaded successfully!", 
          description: `Extracted ${data.pagesCreated} page${data.pagesCreated > 1 ? 's' : ''} from ${variables.file.name}` 
        });
      } else {
        const uploadType = isCover ? "Cover" : "Page";
        toast({
          className: "bg-blue-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
          title: `${uploadType} uploaded successfully!` });
      }
      
      // Reset file input
      const fileInput = document.getElementById('file-upload') as HTMLInputElement;
      if (fileInput) {
        fileInput.value = '';
      }
      
      setShowUploadDialog(false);
      setUploadingFiles([]);
    },
    onError: (error: any) => {
      // Reset PDF processing state
      setUploadProgress({
        isProcessingPDF: false,
        currentFile: "",
        totalFiles: 0,
        currentFileIndex: 0
      });
      
      const errorMessage = error?.message || "Upload failed";
      
      // Show specific message for PDF already exists error
      if (errorMessage.includes("already been uploaded") || errorMessage.includes("delete existing pages")) {
        toast({ 
          className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
          title: "PDF Already Uploaded", 
          description: errorMessage,
          variant: "destructive",
        });
      } else {
        toast({ 
          className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
          title: "Upload failed", 
          description: errorMessage.includes("PDF") ? errorMessage : "Please try again.", 
          variant: "destructive" 
        });
      }
    },
  });

  // Queue published TOC edits; draft yearbooks keep their existing immediate-save flow.
  const addTOCMutation = useMutation({
    mutationFn: async (tocData: typeof newTOCItem) => {
      if (!tocData.title.trim() || !Number.isInteger(Number(tocData.pageNumber)) ||
          Number(tocData.pageNumber) < 1 || Number(tocData.pageNumber) > contentPageItems.length) {
        throw new Error("Enter a section title and a valid content page number.");
      }
      if (yearbook?.isPublished) {
        const tempId = crypto.randomUUID();
        const operation = { type: "create", tempId, title: tocData.title.trim(), pageNumber: Number(tocData.pageNumber) };
        setPendingPublishedEdits(current => ({ ...current, tocOperations: [...current.tocOperations, operation] }));
        setHasUnsavedChanges(true);
        return { queued: true, tempId, title: operation.title, pageNumber: operation.pageNumber };
      }
      return apiRequest("POST", `/api/yearbooks/${yearbook?.id}/table-of-contents`, { ...tocData, yearbookId: yearbook?.id });
    },
    onSuccess: (result: any) => {
      if (result?.queued) {
        setPendingTOCItems(current => [...current, { tempId: result.tempId, title: result.title, pageNumber: result.pageNumber }]);
      } else {
        queryClient.invalidateQueries({ queryKey: yearbookQueryKey });
        toast({ className: "bg-blue-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white", title: "Table of contents item added!" });
      }
      setShowTOCDialog(false);
      setNewTOCItem({ title: "", pageNumber: null });
    },
    onError: (error: any) => {
      toast({ title: "Could not add section", description: error.message || "Please try again.", variant: "destructive" });
    },
  });

  // Update TOC items locally, then persist them in the next published-edit batch.
  const updateTOCMutation = useMutation({
    mutationFn: async ({ tocId, updates }: { tocId: string, updates: any }) => {
      if (yearbook?.isPublished) {
        setPendingPublishedEdits(current => ({
          ...current,
          tocOperations: [...current.tocOperations.filter(item => !(item.type === "update" && item.id === tocId)), { type: "update", id: tocId, ...updates }],
        }));
        setHasUnsavedChanges(true);
        queryClient.setQueryData<Yearbook>(yearbookQueryKey, old => old ? ({
          ...old,
          tableOfContents: old.tableOfContents.map(item => item.id === tocId ? { ...item, ...updates } : item),
        }) : old);
        return { queued: true };
      }
      return apiRequest("PATCH", `/api/yearbooks/table-of-contents/${tocId}`, updates);
    },
    onSuccess: (result: any) => {
      if (!result?.queued) queryClient.invalidateQueries({ queryKey: yearbookQueryKey });
      setEditingTOCId(null);
      if (!result?.queued) toast({ className: "bg-blue-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white", title: "Table of contents item updated!" });
    },
    onError: () => toast({ title: "Update failed", description: "Please try again.", variant: "destructive" }),
  });

  // Delete TOC items optimistically and include the deletion in the next batch.
  const deleteTOCMutation = useMutation({
    mutationFn: async (tocId: string) => {
      if (yearbook?.isPublished) {
        setPendingPublishedEdits(current => ({
          ...current,
          tocOperations: [...current.tocOperations.filter(item => !(item.type === "update" && item.id === tocId)), { type: "delete", id: tocId }],
        }));
        setHasUnsavedChanges(true);
        queryClient.setQueryData<Yearbook>(yearbookQueryKey, old => old ? ({
          ...old,
          tableOfContents: old.tableOfContents.filter(item => item.id !== tocId),
        }) : old);
        return { queued: true };
      }
      return apiRequest("DELETE", `/api/yearbooks/table-of-contents/${tocId}`);
    },
    onSuccess: (result: any) => {
      if (!result?.queued) queryClient.invalidateQueries({ queryKey: yearbookQueryKey });
      if (!result?.queued) toast({ className: "bg-blue-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white", title: "Table of contents item deleted!" });
    },
    onError: () => toast({ className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white", title: "Delete failed", description: "Please try again.", variant: "destructive" }),
  });

  // Publish yearbook mutation
  const publishMutation = useMutation({
    mutationFn: async () => {
      return apiRequest("PATCH", `/api/yearbooks/${yearbook?.id}/publish`, {
        isPublished: true
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/yearbooks", schoolId, year] });
      toast({ 
        className: "bg-blue-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Yearbook published successfully!", description: "Viewers can now access this yearbook." });
    },
    onError: async (error: any) => {
      const message = error?.message || "Please try again.";
      if (message.includes("PUBLISHER_AGREEMENT_REQUIRED") || message.includes("Publisher Agreement")) {
        try {
          const response = await apiRequest("GET", "/api/publisher-agreement/active");
          const agreement = await response.json();
          setPublisherAgreement(agreement);
          setShowPublisherAgreementDialog(true);
          return;
        } catch (agreementError: any) {
          toast({
            className: "bg-red-600/60 border border-white/20 text-white",
            title: "Publisher Agreement unavailable",
            description: agreementError?.message || message,
            variant: "destructive",
          });
          return;
        }
      }
      toast({
        className: "bg-red-600/60 border border-white/20 text-white",
        title: "Publish failed",
        description: message.replace(/^\\d+: /, "").slice(0, 220),
        variant: "destructive",
      });
    },
  });

  // Delete page mutation with optimistic updates for instant feedback
  const deletePageMutation = useMutation({
    mutationFn: async (pageId: string) => {
      // The server permanently deletes the page and renumbers remaining pages.
      await apiRequest("DELETE", `/api/yearbooks/pages/${pageId}`);
      return pageId;
    },
    onMutate: (pageId) => {
      const queryKey = yearbookQueryKey;
      const previousYearbook = queryClient.getQueryData(queryKey);
      const cachedPages = (previousYearbook as any)?.pages ?? yearbook?.pages ?? [];
      const deletedPage = cachedPages.find((page: any) => page.id === pageId);
      void queryClient.cancelQueries({ queryKey });

      // Remove the card from the visible cache immediately; no deleted placeholder.
      queryClient.setQueryData(queryKey, (old: any) => {
        if (!old) return old;
        const pageToDelete = old.pages.find((page: any) => page.id === pageId);
        return {
          ...old,
          pages: old.pages
            .filter((page: any) => page.id !== pageId && page.status !== "draft_deleted")
            .map((page: any) => (
              pageToDelete?.pageType === "content" &&
              page.pageType === "content" &&
              page.pageNumber > pageToDelete.pageNumber
                ? { ...page, pageNumber: page.pageNumber - 1 }
                : page
            )),
        };
      });

      // Acknowledge the action immediately, without waiting for server renumbering.
      const pageType = deletedPage?.pageType;
      const coverType = pageType === "front_cover" ? "Front cover" : "Back cover";
      toast({
        className: "bg-blue-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: pageType === "front_cover" || pageType === "back_cover"
          ? `${coverType} removed`
          : "Page removed",
        description: "Finishing permanent deletion…"
      });

      return { previousYearbook, queryKey };
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: yearbookQueryKey });
    },
    onError: (_error, _variables, context) => {
      if (context?.previousYearbook) {
        queryClient.setQueryData(context.queryKey ?? yearbookQueryKey, context.previousYearbook);
      }
      toast({
        className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Delete failed",
        description: "Please try again.",
        variant: "destructive"
      });
    },
  });

  // Verify password mutation
  const verifyPasswordMutation = useMutation({
    mutationFn: async (password: string) => {
      const userData = localStorage.getItem("user");
      const userId = userData ? JSON.parse(userData).id : null;
      return apiRequest("POST", "/api/auth/verify-password", { password, userId });
    },
  });

  // Delete PDF batch mutation
  const deletePdfBatchMutation = useMutation({
    mutationFn: async (batchId: string) => {
      return apiRequest("DELETE", `/api/yearbooks/pdf-batch/${batchId}`, {});
    },
    onSuccess: (_, batchId) => {
      queryClient.invalidateQueries({ queryKey: ["/api/yearbooks", schoolId, year] });
      setShowDeletePdfDialog(false);
      setDeletePassword("");
      setPdfBatchIdToDelete(null);
      toast({
        className: "bg-blue-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "PDF upload deleted successfully!",
        description: "All pages from this PDF have been removed."
      });
    },
    onError: () => {
      toast({
        className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Delete failed",
        description: "Failed to delete PDF upload. Please try again.",
        variant: "destructive"
      });
    },
  });

  // Reset upload type mutation — deletes all pages and switches the upload type
  const resetUploadTypeMutation = useMutation({
    mutationFn: async (newUploadType: string) => {
      return apiRequest("DELETE", `/api/yearbooks/${yearbook?.id}/reset-upload-type`, { newUploadType });
    },
    onSuccess: (_, newUploadType) => {
      queryClient.invalidateQueries({ queryKey: ["/api/yearbooks", schoolId, year] });
      setShowUploadTypeConfirm(false);
      setPendingUploadType(null);
      setShowSettingsDialog(false);
      toast({
        className: "bg-blue-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Upload type changed",
        description: `Switched to ${newUploadType === 'pdf' ? 'PDF' : 'Image'} upload. All previous content has been deleted.`,
      });
    },
    onError: () => {
      toast({
        className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Failed to change upload type",
        description: "Something went wrong. Please try again.",
        variant: "destructive",
      });
    },
  });

  // Delete all content pages mutation
  const deleteAllPagesMutation = useMutation({
    mutationFn: async () => {
      const contentPages = yearbook?.pages?.filter(p => p.pageType === "content") || [];
      // Delete independent page records concurrently; fail the operation if any deletion fails.
      const results = await Promise.allSettled(
        contentPages.map(page => apiRequest("DELETE", `/api/yearbooks/pages/${page.id}`))
      );
      const failures = results.flatMap((result, index) =>
        result.status === "rejected"
          ? [{ pageId: contentPages[index].id, reason: result.reason }]
          : []
      );
      if (failures.length > 0) {
        console.error("Some yearbook pages could not be deleted:", failures);
        throw new Error(`${failures.length} page${failures.length === 1 ? "" : "s"} could not be deleted. Please retry.`);
      }
      return { deletedCount: contentPages.length };
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/yearbooks", schoolId, year] });
      toast({
        className: "bg-blue-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "All pages deleted",
        description: `Successfully deleted ${data.deletedCount} content page${data.deletedCount !== 1 ? 's' : ''}.`,
      });
      setShowDeleteAllPagesDialog(false);
    },
    onError: (error: any) => {
      console.error("Error deleting all pages:", error);
      toast({
        className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Error",
        description: error.message || "Failed to delete all pages. Please try again.",
        variant: "destructive",
      });
    },
  });

  // Save changes mutation (for published yearbooks)
  const saveChangesMutation = useMutation({
    mutationFn: async () => {
      // File uploads are completed before this mutation runs. Save only publishes drafts and applies metadata changes.
      
      // TOC entries are independent; save them concurrently before publishing drafts.
      await Promise.all(pendingTOCItems.map(tocItem =>
        apiRequest("POST", `/api/yearbooks/${yearbook?.id}/table-of-contents`, {
          ...tocItem,
          yearbookId: yearbook?.id
        })
      ));
      
      // Publish all drafts to make them live
      const result = await apiRequest("POST", `/api/yearbooks/${yearbook?.id}/publish-drafts`, {});
      
      return result;
    },
    onSuccess: () => {
      setPendingPageUploads(prev => {
        prev.forEach(page => {
          URL.revokeObjectURL(page.tempUrl);
          if (page.thumbnailUrl && page.thumbnailUrl !== page.tempUrl) URL.revokeObjectURL(page.thumbnailUrl);
        });
        return [];
      });
      setPendingTOCItems([]);
      setHasUnsavedChanges(false);
      // Invalidating an active query already schedules its refetch.
      // Avoid issuing a second explicit request for the same yearbook.
      void queryClient.invalidateQueries({ queryKey: yearbookQueryKey });
      toast({ 
        className: "bg-blue-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "All changes saved successfully!" 
      });
    },
    onError: (error) => {
      toast({
        className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Save failed", description: "Some changes could not be saved. Please try again.", variant: "destructive" });
    },
  });

  // Discard changes mutation (for published yearbooks)
  const discardChangesMutation = useMutation({
    mutationFn: async () => {
      // Call backend to discard all drafts
      const result = await apiRequest("POST", `/api/yearbooks/${yearbook?.id}/discard-drafts`, {});
      return result;
    },
    onSuccess: () => {
      // Reset local pending state
      setPendingPageUploads(prev => {
        prev.forEach(page => {
          URL.revokeObjectURL(page.tempUrl);
          if (page.thumbnailUrl && page.thumbnailUrl !== page.tempUrl) URL.revokeObjectURL(page.thumbnailUrl);
        });
        return [];
      });
      setPendingTOCItems([]);
      setHasUnsavedChanges(false);
      void queryClient.invalidateQueries({ queryKey: yearbookQueryKey });
      toast({ 
        className: "bg-blue-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Changes discarded", 
        description: "All unsaved changes have been reverted." 
      });
    },
    onError: (error) => {
      toast({
        className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Discard failed", 
        description: "Could not discard changes. Please try again.", 
        variant: "destructive" 
      });
    },
  });

  // One debounced request persists page order, TOC operations, and pricing together.
  const autoSaveMutation = useMutation({
    mutationFn: async (batch: typeof pendingPublishedEdits) => {
      if (!yearbook?.id) throw new Error("Yearbook not found");
      const response = await apiRequest("PATCH", `/api/yearbooks/${yearbook.id}/auto-save`, batch);
      const result = await response.json();
      return { batch, result };
    },
    onSuccess: ({ batch }) => {
      const currentEdits = pendingPublishedEditsRef.current;
      const nextEdits = {
        pageOrder: currentEdits.pageOrder.filter(item => !batch.pageOrder.some(saved => saved.pageId === item.pageId && saved.pageNumber === item.pageNumber)),
        tocOperations: currentEdits.tocOperations.filter(item => !batch.tocOperations.some(saved => JSON.stringify(saved) === JSON.stringify(item))),
        price: currentEdits.price === batch.price ? undefined : currentEdits.price,
      };
      pendingPublishedEditsRef.current = nextEdits;
      setPendingPublishedEdits(nextEdits);
      setPendingTOCItems(current => current.filter(item =>
        !batch.tocOperations.some(operation => operation.type === "create" && operation.tempId === item.tempId)
      ));
      const hasRemaining = nextEdits.pageOrder.length > 0 || nextEdits.tocOperations.length > 0 ||
        !!nextEdits.price || pendingPageUploads.length > 0;
      setHasUnsavedChanges(hasRemaining);
      if (batch.price && nextEdits.price === undefined) setPendingPrice(null);
      setAutoSaveRetryCount(0);
      setLastAutoSaved(new Date());
      setIsAutoSaving(false);
      if (autoSaveMaxWaitRef.current) clearTimeout(autoSaveMaxWaitRef.current);
      autoSaveMaxWaitRef.current = null;
      void queryClient.invalidateQueries({ queryKey: yearbookQueryKey });
      void queryClient.invalidateQueries({ queryKey: ["/api/yearbooks", yearbook?.id, "price-history"] });
      void queryClient.invalidateQueries({ queryKey: ["/api/yearbooks", yearbook?.id, "can-increase-price"] });
    },
    onError: (error: any) => {
      setIsAutoSaving(false);
      setAutoSaveRetryCount(count => Math.min(count + 1, 5));
      console.error("Published Yearbook auto-save failed; changes remain queued:", error);
    },
  });

  useEffect(() => {
    const hasQueuedEdits = pendingPublishedEdits.pageOrder.length > 0 ||
      pendingPublishedEdits.tocOperations.length > 0 || !!pendingPublishedEdits.price;
    if (!yearbook?.isPublished || isUploading || autoSaveMutation.isPending) return;
    if (!hasQueuedEdits) {
      if (autoSaveDebounceRef.current) clearTimeout(autoSaveDebounceRef.current);
      if (autoSaveMaxWaitRef.current) clearTimeout(autoSaveMaxWaitRef.current);
      autoSaveDebounceRef.current = null;
      autoSaveMaxWaitRef.current = null;
      return;
    }

    if (autoSaveDebounceRef.current) clearTimeout(autoSaveDebounceRef.current);
    const retryDelay = autoSaveRetryCount > 0 ? Math.min(30000, 1000 * (2 ** autoSaveRetryCount)) : 4000;
    autoSaveDebounceRef.current = setTimeout(() => {
      if (!autoSaveMutation.isPending) {
        setIsAutoSaving(true);
        autoSaveMutation.mutate(pendingPublishedEditsRef.current);
      }
    }, retryDelay);

    if (!autoSaveMaxWaitRef.current) {
      autoSaveMaxWaitRef.current = setTimeout(() => {
        if (!autoSaveMutation.isPending) {
          setIsAutoSaving(true);
          autoSaveMutation.mutate(pendingPublishedEditsRef.current);
        }
      }, 15000);
    }

    return () => {
      if (autoSaveDebounceRef.current) clearTimeout(autoSaveDebounceRef.current);
    };
  }, [pendingPublishedEdits, yearbook?.isPublished, isUploading, autoSaveRetryCount, autoSaveMutation.isPending]);

  useEffect(() => () => {
    if (autoSaveDebounceRef.current) clearTimeout(autoSaveDebounceRef.current);
    if (autoSaveMaxWaitRef.current) clearTimeout(autoSaveMaxWaitRef.current);
  }, []);

  // Apply page swaps optimistically and queue them for the shared debounced save.
  const swapPagesMutation = useMutation({
    mutationFn: async ({ page1Id, page2Id, page1Number, page2Number }: {
      page1Id: string; page2Id: string; page1Number: number; page2Number: number;
    }) => {
      if (yearbook?.isPublished) {
        queuePageOrderUpdates([
          { pageId: page1Id, pageNumber: page2Number },
          { pageId: page2Id, pageNumber: page1Number },
        ]);
      } else if (yearbook?.id) {
        await apiRequest("POST", `/api/yearbooks/${yearbook.id}/pages/reorder`, {
          updates: [
            { pageId: page1Id, pageNumber: page2Number },
            { pageId: page2Id, pageNumber: page1Number },
          ],
        });
      }
      queryClient.setQueryData<Yearbook>(yearbookQueryKey, old => old ? ({
        ...old,
        pages: old.pages.map(page =>
          page.id === page1Id ? { ...page, pageNumber: page2Number } :
          page.id === page2Id ? { ...page, pageNumber: page1Number } : page
        ),
      }) : old);
      return true;
    },
    onSuccess: () => {
      setEditingPageId(null);
      setTempPageNumber(0);
    },
  });

  const createPendingPageThumbnail = (file: File, tempId: string | number) => {
    void createImageThumbnailUrl(file).then((thumbnailUrl) => {
      if (!thumbnailUrl) return;
      setPendingPageUploads(prev => prev.map(page =>
        page.tempId === tempId ? { ...page, thumbnailUrl } : page
      ));
    });
  };

  const extractUploadedPageIds = (response: any): string[] => {
    const pages = Array.isArray(response?.pages) ? response.pages : [response];
    return pages
      .map((page: any) => page?.id)
      .filter((id: unknown): id is string => typeof id === "string");
  };

  const deleteUploadedPages = async (pageIds: string[]): Promise<string[]> => {
    const uniquePageIds = Array.from(new Set(pageIds));
    const results = await Promise.allSettled(
      uniquePageIds.map(pageId =>
        apiRequest("DELETE", `/api/yearbooks/pages/${pageId}`)
      )
    );

    return results.flatMap((result, index) => {
      if (result.status === "fulfilled") return [];
      console.error(
        "Failed to remove cancelled upload " + uniquePageIds[index] + ":",
        result.reason
      );
      return [uniquePageIds[index]];
    });
  };

  // Resize oversized images before upload. PDFs and small images pass through unchanged.
  const prepareYearbookImageForUpload = async (file: File): Promise<File> => {
    if (!file.type.startsWith("image/") || file.size < 1.5 * 1024 * 1024) return file;
    if (typeof createImageBitmap !== "function") return file;

    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(file);
      const maxDimension = 2560;
      const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
      if (scale === 1 && file.size < 3 * 1024 * 1024) return file;

      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) return file;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      const outputType = file.type === "image/png" ? "image/png"
        : file.type === "image/webp" ? "image/webp" : "image/jpeg";
      const blob = await new Promise<Blob | null>(resolve =>
        canvas.toBlob(resolve, outputType, outputType === "image/png" ? undefined : 0.88)
      );
      if (!blob || blob.size >= file.size) return file;

      const extension = outputType === "image/jpeg" ? ".jpg"
        : outputType === "image/webp" ? ".webp" : ".png";
      const baseName = file.name.replace(/\.[^.]+$/, "");
      return new File([blob], baseName + extension, {
        type: outputType,
        lastModified: file.lastModified,
      });
    } catch (error) {
      console.warn("Image optimisation skipped; uploading original file.", error);
      return file;
    } finally {
      bitmap?.close();
    }
  };

  // Enhanced upload function with progress tracking
  const uploadFileWithProgress = async (file: File, pageType: string, title: string, yearbookId: string, fileId: string, pageNumber?: number): Promise<any> => {
    const uploadFile = await prepareYearbookImageForUpload(file);
    return new Promise((resolve, reject) => {
      setFileUploadProgress(prev => {
        const next = new Map(prev);
        const current = next.get(fileId);
        next.set(fileId, { ...current, file, progress: 0, status: 'uploading' });
        return next;
      });
      if (file.type === 'application/pdf') {
        setUploadProgress(prev => ({ ...prev, isProcessingPDF: true, currentFile: file.name }));
      }
      const formData = new FormData();
      formData.append('file', uploadFile, uploadFile.name);
      formData.append('pageType', pageType);
      formData.append('title', title);
      if (pageType === 'content' && pageNumber !== undefined) {
        formData.append('pageNumber', pageNumber.toString());
      }
      
      const xhr = new XMLHttpRequest();
      activeUploadXhrRef.current = xhr;
      activeUploadFileIdRef.current = fileId;
      
      // Track upload progress
      xhr.upload.addEventListener('progress', (e) => {
        if (e.lengthComputable) {
          const percentComplete = (e.loaded / e.total) * 100;
          setFileUploadProgress(prev => {
            const newMap = new Map(prev);
            const current = newMap.get(fileId);
            if (current) {
              newMap.set(fileId, { ...current, progress: percentComplete });
            }
            return newMap;
          });
        }
      });
      
      // Handle completion
      xhr.addEventListener('load', () => {
        if (activeUploadXhrRef.current === xhr) {
          activeUploadXhrRef.current = null;
          activeUploadFileIdRef.current = null;
        }

        let response: any = {};
        try {
          response = xhr.responseText ? JSON.parse(xhr.responseText) : {};
        } catch {
          const message = "The server returned an invalid upload response.";
          setFileUploadProgress(prev => {
            const next = new Map(prev);
            const current = next.get(fileId);
            if (current) next.set(fileId, { ...current, status: 'failed', error: message });
            return next;
          });
          reject(new Error(message));
          return;
        }

        if (xhr.status >= 200 && xhr.status < 300) {
          const uploadedPageIds = extractUploadedPageIds(response);
          uploadedPageIds.forEach(pageId => uploadedPageIdsRef.current.add(pageId));
          if (uploadCancelledRef.current || cancelledUploadIdsRef.current.has(fileId)) {
            void deleteUploadedPages(uploadedPageIds).finally(() => {
              uploadedPageIds.forEach(pageId => uploadedPageIdsRef.current.delete(pageId));
              reject(new Error("Upload cancelled"));
            });
            return;
          }

          setFileUploadProgress(prev => {
            const next = new Map(prev);
            const current = next.get(fileId);
            if (current) next.set(fileId, { ...current, progress: 100, status: 'completed' });
            return next;
          });
          resolve(response);
          return;
        }

        const message = typeof response?.message === "string"
          ? response.message
          : `Upload failed (HTTP ${xhr.status}).`;
        setFileUploadProgress(prev => {
          const next = new Map(prev);
          const current = next.get(fileId);
          if (current) next.set(fileId, { ...current, status: 'failed', error: message });
          return next;
        });
        reject(new Error(message));
      });
      
      // Handle cancellation and network errors
      xhr.addEventListener('abort', () => {
        if (activeUploadXhrRef.current === xhr) {
          activeUploadXhrRef.current = null;
          activeUploadFileIdRef.current = null;
        }
        reject(new Error("Upload cancelled"));
      });

      xhr.addEventListener('error', () => {
        if (activeUploadXhrRef.current === xhr) {
          activeUploadXhrRef.current = null;
          activeUploadFileIdRef.current = null;
        }
        setFileUploadProgress(prev => {
          const newMap = new Map(prev);
          const current = newMap.get(fileId);
          if (current) {
            newMap.set(fileId, { ...current, status: 'failed', error: 'Network error occurred' });
          }
          return newMap;
        });
        reject(new Error('Network error occurred'));
      });
      
      xhr.open('POST', `/api/yearbooks/${yearbookId}/upload-page`);
      const authHeader = getYearbookUploadAuthHeader();
      if (!authHeader) {
        reject(new Error("Authentication required. Please sign in again."));
        return;
      }
      xhr.setRequestHeader("Authorization", authHeader);
      xhr.send(formData);
    });
  };
  
  const getUploadFileId = (file: File, index: number) => `${file.name}-${file.lastModified}-${index}`;

  const startFileUploads = async (files: File[]) => {
    if (!yearbook?.id) return;

    uploadCancelledRef.current = false;
    cancelledUploadIdsRef.current.clear();
    uploadedPageIdsRef.current.clear();
    setIsUploading(true);
    const initialProgress = new Map<string, { file: File; progress: number; status: 'pending' | 'uploading' | 'completed' | 'failed'; error?: string }>();
    files.forEach((file, index) => {
      initialProgress.set(getUploadFileId(file, index), { file, progress: 0, status: 'pending' });
    });
    setFileUploadProgress(initialProgress);

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const fileId = getUploadFileId(file, i);
        if (uploadCancelledRef.current) break;
        if (cancelledUploadIdsRef.current.has(fileId)) continue;
        const pageNumber = (yearbook.pages?.filter(p => p.pageType === 'content').length || 0) + i + 1;
        const title = selectedPageType === 'front_cover' ? 'Front Cover' :
          selectedPageType === 'back_cover' ? 'Back Cover' : `Page ${pageNumber}`;

        try {
          await uploadFileWithProgress(file, selectedPageType, title, yearbook.id, fileId, pageNumber);
        } catch (error: any) {
          if (cancelledUploadIdsRef.current.has(fileId)) continue;
          setFileUploadProgress(prev => {
            const next = new Map(prev);
            const current = next.get(fileId);
            if (current) next.set(fileId, { ...current, status: 'failed', error: error?.message || 'Upload failed' });
            return next;
          });
          console.error(`Failed to upload ${file.name}:`, error);
        }
      }
    } finally {
      setIsUploading(false);
      setUploadProgress({ isProcessingPDF: false, currentFile: '', totalFiles: 0, currentFileIndex: 0 });
    }
  };

  // Retry failed upload
  const retryUpload = async (fileId: string) => {
    const fileInfo = fileUploadProgress.get(fileId);
    if (!fileInfo || !yearbook?.id) return;
    
    const pageNumber = (yearbook?.pages?.filter(p => p.pageType === "content")?.length || 0) + 1;
    const title = selectedPageType === "front_cover" ? "Front Cover" : 
                  selectedPageType === "back_cover" ? "Back Cover" : 
                  `Page ${pageNumber}`;
    
    try {
      setIsUploading(true);
      await uploadFileWithProgress(fileInfo.file, selectedPageType, title, yearbook.id, fileId);
      toast({
        className: "bg-blue-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Upload successful!",
        description: `${fileInfo.file.name} uploaded successfully.`
      });
      queryClient.invalidateQueries({ queryKey: ["/api/yearbooks", schoolId, year] });
    } catch (error: any) {
      toast({
        className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Retry failed",
        description: error.message,
        variant: "destructive"
      });
    } finally {
      setIsUploading(false);
    }
  };
  
  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    if (files.length > 0) {
      // Validate file types based on uploadType
      const invalidFiles = files.filter(file => {
        const isImage = file.type.startsWith('image/');
        const isPDF = file.type === 'application/pdf';
        
        // For PDF upload mode
        if (yearbook?.uploadType === "pdf") {
          // Covers not applicable in PDF mode
          if (selectedPageType !== "content") {
            return true; // Invalid
          }
          // Only PDFs allowed in PDF mode
          return !isPDF;
        }
        
        // For image upload mode (or default)
        // Covers only allow images
        if (selectedPageType !== "content") {
          return !isImage;
        }
        
        // Content pages allow only images in image mode
        return !isImage;
      });
      
      if (invalidFiles.length > 0) {
        const allowedTypes = yearbook?.uploadType === "pdf" 
          ? "PDF files only" 
          : (selectedPageType === "content" ? "images only" : "images only");
        toast({ 
          className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
          title: "Invalid file type", 
          description: `For ${selectedPageType === "content" ? "content pages" : "covers"}, please upload ${allowedTypes}.`, 
          variant: "destructive" 
        });
        // Reset file input
        event.target.value = '';
        return;
      }
      
      // Enhanced PDF validation
      const pdfFiles = files.filter(file => file.type === 'application/pdf');
      
      // Check PDF file sizes (limit to 50MB per PDF)
      const oversizedPDFs = pdfFiles.filter(file => file.size > 50 * 1024 * 1024);
      if (oversizedPDFs.length > 0) {
        toast({
          className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
          title: "PDF file too large",
          description: `PDF files must be under 50MB. Please compress or split larger PDFs.`,
          variant: "destructive"
        });
        event.target.value = '';
        return;
      }
      
      // Check total file sizes (limit to 100MB total)
      const totalSize = files.reduce((sum, file) => sum + file.size, 0);
      if (totalSize > 100 * 1024 * 1024) {
        toast({
          className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
          title: "Upload size limit exceeded",
          description: "Total upload size must be under 100MB. Please reduce file sizes or upload fewer files.",
          variant: "destructive"
        });
        event.target.value = '';
        return;
      }
      
      // For front/back covers, only allow single file
      if (selectedPageType !== "content" && files.length > 1) {
        toast({
          className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
          title: "Multiple files not allowed", description: "Only one file allowed for covers.", variant: "destructive" });
        // Reset file input
        event.target.value = '';
        return;
      }
      
      // Warn about mixing PDFs with images
      const imageFiles = files.filter(file => file.type.startsWith('image/'));
      if (pdfFiles.length > 0 && imageFiles.length > 0) {
        toast({
          className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
          title: "Mixed file types detected",
          description: "Consider uploading PDFs and images separately for better organization.",
          variant: "default"
        });
      }
      
      // Inform about multiple PDFs
      if (pdfFiles.length > 1) {
        toast({
          className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
          title: "Multiple PDFs selected",
          description: `${pdfFiles.length} PDFs will be processed. Each PDF page will become a separate yearbook page.`,
          variant: "default"
        });
      }
      
      setUploadingFiles(files);
      void startFileUploads(files);
    }
  };
  
  const removeUploadingFile = (index: number) => {
    const file = uploadingFiles[index];
    const fileId = file
      ? Array.from(fileUploadProgress.entries()).find(([_, info]) => info.file === file)?.[0]
      : undefined;

    setUploadingFiles(prev => prev.filter((_, i) => i !== index));
    if (fileId) {
      setFileUploadProgress(prev => {
        const next = new Map(prev);
        next.delete(fileId);
        return next;
      });
    }
  };

  const handleUploadSubmit = async () => {
    if (uploadingFiles.length === 0) return;
    if (!allSelectedFilesUploaded) {
      toast({
        className: "bg-orange-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Uploads are not finished",
        description: "Wait for every file to finish uploading, then try again.",
        variant: "default"
      });
      return;
    }

    uploadedPageIdsRef.current.clear();
    await queryClient.invalidateQueries({ queryKey: ["/api/yearbooks", schoolId, year] });
    toast({
      className: "bg-blue-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
      title: "Files added successfully!",
      description: `${uploadingFiles.length} file${uploadingFiles.length === 1 ? '' : 's'} ready in the yearbook.`
    });

    setUploadingFiles([]);
    setFileUploadProgress(new Map());
    setShowUploadDialog(false);
    const fileInput = document.getElementById('file-upload') as HTMLInputElement;
    if (fileInput) fileInput.value = '';
  };

  const cancelFileUpload = (fileId: string) => {
    const fileInfo = fileUploadProgress.get(fileId);
    if (!fileInfo) return;

    cancelledUploadIdsRef.current.add(fileId);
    if (activeUploadFileIdRef.current === fileId && activeUploadXhrRef.current) {
      activeUploadXhrRef.current.abort();
      activeUploadXhrRef.current = null;
      activeUploadFileIdRef.current = null;
    }

    setUploadingFiles(prev => prev.filter(file => file !== fileInfo.file));
    setFileUploadProgress(prev => {
      const next = new Map(prev);
      next.delete(fileId);
      return next;
    });
  };

  // Closing the dialog is deliberately non-destructive. Once the PDF has
  // reached the server, its Cloudinary conversion continues independently of
  // whether this dialog remains visible. Aborting the XHR at this stage can
  // discard the response while the server still creates the page records.
  const handleUploadCancel = () => {
    setShowUploadDialog(false);
  };
  const handleAddTOC = () => {
    addTOCMutation.mutate(newTOCItem);
  };

  const [previewPageId, setPreviewPageId] = useState<string | null>(null);
  const [previewPendingUrl, setPreviewPendingUrl] = useState<string | null>(null);
  const [showPreviewDialog, setShowPreviewDialog] = useState(false);


  const handleDeletePendingPage = (tempId: string) => {
    const pendingPage = pendingPageUploads.find(page => page.tempId === tempId);
    if (!pendingPage) return;

    setPendingPageUploads(prev => prev.filter(page => page.tempId !== tempId));
    URL.revokeObjectURL(pendingPage.tempUrl);
    if (pendingPage.thumbnailUrl && pendingPage.thumbnailUrl !== pendingPage.tempUrl) {
      URL.revokeObjectURL(pendingPage.thumbnailUrl);
    }
    if (pendingPageUploads.length === 1) setHasUnsavedChanges(false);
  };

  // Drag and drop handlers
  const handleDragStart = (event: DragStartEvent) => {
    overIdRef.current = null;
    setIsOverDeleteZone(false);
    setActivePageId(event.active.id as string);
  };

  const handleDragCancel = () => {
    setActivePageId(null);
    overIdRef.current = null;
    setIsOverDeleteZone(false);
  };
  
  const handleDragOver = (event: any) => {
    const nextOverId = event.over?.id == null ? null : String(event.over.id);
    if (nextOverId === overIdRef.current) return;

    overIdRef.current = nextOverId;
    const nextIsOverDeleteZone = nextOverId === MOBILE_DELETE_DROP_ZONE_ID;
    setIsOverDeleteZone((previous) => (
      previous === nextIsOverDeleteZone ? previous : nextIsOverDeleteZone
    ));
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    const activeId = String(active.id);
    const dropTargetId = over?.id == null ? null : String(over.id);

    setActivePageId(null);
    overIdRef.current = null;
    setIsOverDeleteZone(false);

    if (dropTargetId === MOBILE_DELETE_DROP_ZONE_ID) {
      if (yearbook?.pages?.some(page => page.id === activeId)) {
        deletePageMutation.mutate(activeId);
      } else {
        handleDeletePendingPage(activeId);
      }
      return;
    }

    if (!over || activeId === String(over.id)) return;

    const allItems = contentPageItems;
    const activeIndex = allItems.findIndex(item => item.id === activeId);
    const overIndex = allItems.findIndex(item => item.id === String(over.id));
    if (activeIndex < 0 || overIndex < 0) return;

    const reordered = arrayMove(allItems, activeIndex, overIndex);
    const publishedUpdates: Array<{ pageId: string; pageNumber: number }> = [];
    const pendingUpdates: typeof pendingPageUploads = [];

    reordered.forEach((item, index) => {
      const pageNumber = index + 1;
      if (item.type === "published") {
        if (item.pageNumber !== pageNumber) {
          publishedUpdates.push({ pageId: item.id, pageNumber });
        }
      } else {
        pendingUpdates.push({ ...item.data, pageNumber });
      }
    });

    const previousYearbook = queryClient.getQueryData<Yearbook>(yearbookQueryKey);
    const previousPendingPages = pendingPageUploads;

    if (pendingUpdates.length > 0) {
      setPendingPageUploads(prev => [
        ...prev.filter(page => page.pageType !== "content"),
        ...pendingUpdates,
      ]);
    }

    if (publishedUpdates.length === 0) return;

    queryClient.setQueryData<Yearbook>(yearbookQueryKey, oldData => {
      if (!oldData?.pages) return oldData;
      const updatesById = new Map(publishedUpdates.map(update => [update.pageId, update.pageNumber]));
      return {
        ...oldData,
        pages: oldData.pages.map(page => {
          const pageNumber = updatesById.get(page.id);
          return pageNumber === undefined ? page : { ...page, pageNumber };
        }),
      };
    });

    if (yearbook?.isPublished) {
      queuePageOrderUpdates(publishedUpdates);
      return;
    }

    try {
      await apiRequest("POST", `/api/yearbooks/${yearbook?.id}/pages/reorder`, {
        updates: publishedUpdates,
      });
      await queryClient.invalidateQueries({ queryKey: yearbookQueryKey });
    } catch (error: any) {
      if (previousYearbook) queryClient.setQueryData(yearbookQueryKey, previousYearbook);
      setPendingPageUploads(previousPendingPages);
      toast({
        className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Failed to reorder pages",
        description: error?.message || "Changes have been reverted. Please try again.",
        variant: "destructive",
      });
    }
  };

  // Handle manual page number change (swap pages)
  const handleManualPageChange = async (pageId: string, newPageNumber: number) => {
    // Combine published and pending pages
    const publishedPages = (yearbook?.pages?.filter(p => p.pageType === "content") || []).map(p => ({ 
      type: 'published' as const, 
      data: p, 
      pageNumber: p.pageNumber,
      id: p.id
    }));
    
    const pendingPages = pendingPageUploads.filter(p => p.pageType === "content").map(p => ({ 
      type: 'pending' as const, 
      data: p, 
      pageNumber: p.pageNumber,
      id: p.tempId
    }));
    
    const allPages = [...publishedPages, ...pendingPages].sort((a, b) => a.pageNumber - b.pageNumber);
    
    // Find current page and target page by visual position
    const currentPageIndex = allPages.findIndex(p => p.id === pageId);
    const targetPageIndex = newPageNumber - 1; // Convert to 0-based index
    
    if (currentPageIndex === -1 || targetPageIndex < 0 || targetPageIndex >= allPages.length || currentPageIndex === targetPageIndex) {
      toast({
        className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Invalid page number", 
        description: "Please enter a valid page number.", 
        variant: "destructive" 
      });
      setEditingPageId(null);
      setTempPageNumber(0);
      return;
    }
    
    const currentItem = allPages[currentPageIndex];
    const targetItem = allPages[targetPageIndex];
    const currentPageNumber = currentItem.pageNumber;
    const targetPageNumber = targetItem.pageNumber;
    
    // Clear editing state
    setEditingPageId(null);
    setTempPageNumber(0);
    
    // Handle different swap scenarios
    if (currentItem.type === 'published' && targetItem.type === 'published') {
      // Both published - persist both positions atomically.
      swapPagesMutation.mutate({
        page1Id: currentItem.id,
        page2Id: targetItem.id,
        page1Number: currentPageNumber,
        page2Number: targetPageNumber
      });
    } else if (currentItem.type === 'pending' && targetItem.type === 'pending') {
      // Both pending - swap in state
      const updatedPending = pendingPageUploads.map(p => {
        if (p.tempId === currentItem.id) {
          return { ...p, pageNumber: targetPageNumber };
        } else if (p.tempId === targetItem.id) {
          return { ...p, pageNumber: currentPageNumber };
        }
        return p;
      });
      setPendingPageUploads(updatedPending);
    } else if (currentItem.type === 'published' && targetItem.type === 'pending') {
      // Persist the saved page first, then update the pending page from the latest state.
      try {
        queuePageOrderUpdates([{ pageId: currentItem.id, pageNumber: targetPageNumber }]);
        setPendingPageUploads(prev => prev.map(page =>
          page.tempId === targetItem.id ? { ...page, pageNumber: currentPageNumber } : page
        ));
      } catch (error: any) {
        toast({
          className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
          title: "Failed to move page",
          description: error?.message || "Please try again.",
          variant: "destructive",
        });
      }
    } else if (currentItem.type === 'pending' && targetItem.type === 'published') {
      // Persist the saved page first, then update the pending page from the latest state.
      try {
        queuePageOrderUpdates([{ pageId: targetItem.id, pageNumber: currentPageNumber }]);
        setPendingPageUploads(prev => prev.map(page =>
          page.tempId === currentItem.id ? { ...page, pageNumber: targetPageNumber } : page
        ));
      } catch (error: any) {
        toast({
          className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
          title: "Failed to move page",
          description: error?.message || "Please try again.",
          variant: "destructive",
        });
      }
    }
  };

  // Start editing page number
  const startEditingPageNumber = (pageId: string, currentPageNumber: number) => {
    setEditingPageId(pageId);
    setTempPageNumber(currentPageNumber);
  };

  // Cancel editing page number
  const cancelEditingPageNumber = () => {
    setEditingPageId(null);
    setTempPageNumber(0);
  };

  // Basic reorder functions using up/down buttons (kept for compatibility)
  const handleReorderPage = (pageId: string, direction: 'up' | 'down') => {
    const contentPages = yearbook?.pages?.filter(p => p.pageType === "content").sort((a, b) => a.pageNumber - b.pageNumber) || [];
    const currentPage = contentPages.find(p => p.id === pageId);
    
    if (!currentPage) return;
    
    const currentIndex = contentPages.findIndex(p => p.id === pageId);
    
    if (direction === 'up' && currentIndex > 0) {
      const targetPage = contentPages[currentIndex - 1];
      // Swap both page positions atomically.
      swapPagesMutation.mutate({
        page1Id: currentPage.id,
        page2Id: targetPage.id,
        page1Number: currentPage.pageNumber,
        page2Number: targetPage.pageNumber,
      });
    } else if (direction === 'down' && currentIndex < contentPages.length - 1) {
      const targetPage = contentPages[currentIndex + 1];
      // Swap both page positions atomically.
      swapPagesMutation.mutate({
        page1Id: currentPage.id,
        page2Id: targetPage.id,
        page1Number: currentPage.pageNumber,
        page2Number: targetPage.pageNumber,
      });
    }
  };

  // Keep the left/right controls on the same reorder path as manual page swaps.
  // This handles published↔published, pending↔pending, and mixed page pairs.
  const movePage = (pageId: string, direction: "left" | "right") => {
    const currentIndex = contentPageItems.findIndex((item) => item.id === pageId);
    if (currentIndex < 0) return;

    const targetIndex = currentIndex + (direction === "left" ? -1 : 1);
    if (targetIndex < 0 || targetIndex >= contentPageItems.length) return;

    handleManualPageChange(pageId, targetIndex + 1);
  };

  const handleMovePageLeft = (pageId: string) => movePage(pageId, "left");
  const handleMovePageRight = (pageId: string) => movePage(pageId, "right");

  const canPublish = yearbook?.pages?.some(p => p.pageType === "front_cover") && 
                    yearbook?.pages?.some(p => p.pageType === "back_cover") &&
                    (BETA_VERSION || (yearbook?.price && Number(yearbook.price) >= 1000 && Number(yearbook.price) <= 250000));

interface PageNumberSwapDialogProps {
  pageId: string;
  currentPageNumber: number;
  imageUrl: string;
  imageAlt: string;
  totalPages: number;
  isPortraitViewport: boolean;
  editingPageId: string | null;
  tempPageNumber: number;
  onStartEditingPageNumber: (pageId: string, currentPageNumber: number) => void;
  onCancelEditingPageNumber: () => void;
  onManualPageChange: (pageId: string, newPageNumber: number) => void;
  accentClassName?: string;
}

function PageNumberSwapDialog({
  pageId,
  currentPageNumber,
  imageUrl,
  imageAlt,
  totalPages,
  isPortraitViewport,
  editingPageId,
  tempPageNumber,
  onStartEditingPageNumber,
  onCancelEditingPageNumber,
  onManualPageChange,
  accentClassName = 'hover:text-blue-300',
}: PageNumberSwapDialogProps) {
  const isOpen = editingPageId === pageId;
  const isValidTarget = Number.isInteger(tempPageNumber) && tempPageNumber >= 1 && tempPageNumber <= totalPages;
  const canSwap = isValidTarget && tempPageNumber !== currentPageNumber && totalPages > 1;

  const handleSubmit = () => {
    if (canSwap) {
      onManualPageChange(pageId, tempPageNumber);
    }
  };

  const pageNumberLabel = (
    <span
      className={`text-xs font-medium text-white cursor-pointer transition-colors ${accentClassName}`} 
      role="button"
      tabIndex={0}
      onClick={() => onStartEditingPageNumber(pageId, currentPageNumber)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onStartEditingPageNumber(pageId, currentPageNumber);
        }
      }}
      title="Click to edit page number"
      data-testid={`text-page-number-${pageId}`}
    >
      Page {currentPageNumber}
    </span>
  );

  const inlineEditor = editingPageId === pageId ? (
    <div className="flex items-center gap-1">
      <span className="text-xs text-white">Page</span>
      <Input
        type="number"
        min={1}
        max={totalPages}
        step={1}
        inputMode="numeric"
        value={tempPageNumber || ''}
        onChange={(e) => {
          const rawValue = e.target.value;
          if (rawValue === '') {
            onStartEditingPageNumber(pageId, 0);
            return;
          }
          const nextValue = Number(rawValue);
          if (Number.isInteger(nextValue) && nextValue >= 1 && nextValue <= totalPages) {
            onStartEditingPageNumber(pageId, nextValue);
          }
        }}
        onBlur={() => {
          if (canSwap) {
            onManualPageChange(pageId, tempPageNumber);
          } else {
            onCancelEditingPageNumber();
          }
        }}
        onKeyDown={(e) => {
          if (['e', 'E', '+', '-', '.'].includes(e.key)) {
            e.preventDefault();
          } else if (e.key === 'Enter') {
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            onCancelEditingPageNumber();
          }
        }}
        onFocus={(e) => e.currentTarget.select()}
        className="w-12 h-6 text-xs px-1 bg-white/20 border-white/30 text-white"
        autoFocus
        data-testid={`input-page-number-${pageId}`}
      />
    </div>
  ) : pageNumberLabel;

  return isPortraitViewport ? (
    <>
      {pageNumberLabel}
      <Dialog open={isOpen} onOpenChange={(open) => !open && onCancelEditingPageNumber()}>
        <DialogContent className="bg-slate-900 border-white/20 text-white sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Swap page position</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-white/70">Enter the page you want this current one to swap with</p>
            <div className="space-y-2">
              <Label htmlFor={`page-number-swap-${pageId}`} className="text-white">Target page number</Label>
              <Input
                id={`page-number-swap-${pageId}`}
                type="number"
                min={1}
                max={totalPages}
                step={1}
                inputMode="numeric"
                value={tempPageNumber || ''}
                onChange={(e) => {
                  const rawValue = e.target.value;
                  if (rawValue === '') {
                    onStartEditingPageNumber(pageId, 0);
                    return;
                  }
                  const nextValue = Number(rawValue);
                  if (Number.isInteger(nextValue) && nextValue >= 1 && nextValue <= totalPages) {
                    onStartEditingPageNumber(pageId, nextValue);
                  }
                }}
                onKeyDown={(e) => {
                  if (['e', 'E', '+', '-', '.'].includes(e.key)) {
                    e.preventDefault();
                  } else if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSubmit();
                  } else if (e.key === 'Escape') {
                    onCancelEditingPageNumber();
                  }
                }}
                onFocus={(e) => e.currentTarget.select()}
                autoFocus
                className="bg-white/10 border-white/30 text-white placeholder:text-white/50"
                data-testid={`input-page-number-${pageId}`}
              />
              <p className="text-xs text-white/50">Enter a whole number from 1 to {totalPages}.</p>
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={onCancelEditingPageNumber} className="text-white bg-white/10 border-white/20 hover:bg-white/20">
                Cancel
              </Button>
              <Button type="button" onClick={handleSubmit} disabled={!canSwap} className="bg-blue-600 hover:bg-blue-700">
                Swap page
              </Button>
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-black/20 p-2">
            <img
              src={imageUrl}
              alt={imageAlt}
              className="max-h-64 w-full rounded-md object-contain"
            />
          </div>
</DialogContent>
      </Dialog>
    </>
  ) : inlineEditor;
}

// Sortable Page Component (with drag and drop)// Sortable Page Component (with drag and drop)
interface SortablePageProps {
  page: YearbookPage;
  index: number;
  onDelete: (pageId: string) => void;
  allowDelete?: boolean;
  reorderPending: boolean;
  totalPages: number;
  isPortraitViewport: boolean;
  isDragging?: boolean;
  isOverDeleteZone?: boolean;
  editingPageId: string | null;
  tempPageNumber: number;
  onStartEditingPageNumber: (pageId: string, currentPageNumber: number) => void;
  onCancelEditingPageNumber: () => void;
  onManualPageChange: (pageId: string, newPageNumber: number) => void;
  onMoveLeft: (pageId: string) => void;
  onMoveRight: (pageId: string) => void;
  aspectRatio?: string | null;
}

function SortablePage({ 
  page, 
  index, 
  onDelete,
  allowDelete = true,
  reorderPending,
  totalPages,
  isPortraitViewport,
  isDragging = false,
  isOverDeleteZone = false,
  editingPageId,
  tempPageNumber,
  onStartEditingPageNumber,
  onCancelEditingPageNumber,
  onManualPageChange,
  onMoveLeft,
  onMoveRight,
  aspectRatio,
}: SortablePageProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging: isSortableDragging,
    isOver,
  } = useSortable({ 
    id: page.id,
    // Animate layout changes even when the reorder comes from the arrow controls
    // rather than a drag gesture.
    animateLayoutChanges: (args) => defaultAnimateLayoutChanges({ ...args, wasDragging: true }),
    transition: {
      duration: 180,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    },
  });

  const isBeingPulledIntoTrash = isDragging && isOverDeleteZone;
  const sortableTransform = CSS.Transform.toString(transform);
  const style = {
    // Keep dnd-kit translation immediate so the card never trails the finger.
    // Animate independent transform properties for the trash "suck-in" effect.
    transform: sortableTransform,
    scale: isBeingPulledIntoTrash ? 0.16 : 1,
    rotate: isBeingPulledIntoTrash ? '-9deg' : '0deg',
    opacity: isBeingPulledIntoTrash ? 0.22 : 1,
    transition: isSortableDragging
      ? 'scale 160ms cubic-bezier(0.2, 0.8, 0.2, 1), rotate 160ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 160ms ease'
      : (transition || 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)'),
    willChange: isSortableDragging ? 'transform, scale, rotate, opacity' : undefined,
    zIndex: isSortableDragging ? 999 : 1,
  };

  const isDraftPage = page.status === 'draft' || page.status === 'draft_deleted';
  const secureImageUrl = useMemo(
    () => getSecureImageUrl(page.imageUrl) || '',
    [page.imageUrl]
  );
  const previewImageUrl = useMemo(
    () => getSecureImageUrl(page.thumbnailUrl || page.imageUrl) || '',
    [page.thumbnailUrl, page.imageUrl]
  );

  return (
    <div
      ref={setNodeRef}
      style={{
        ...style,
        aspectRatio: aspectRatio || '3/4',
        contentVisibility: 'auto',
      }}
      className={`relative border rounded-xl p-3 bg-slate-950/40 border-white/15 shadow-none w-full min-w-0 flex flex-col
        ${isSortableDragging 
          ? 'ring-4 ring-orange-400/50'
          : (isDraftPage ? 'border-orange-400/40' : '')
        }
        ${isOver && !isSortableDragging 
          ? (isDraftPage
            ? 'ring-4 ring-orange-400/60 border-orange-400 shadow-xl shadow-orange-500/30 scale-105'
            : 'ring-4 ring-blue-400/60 border-blue-400 shadow-xl shadow-blue-500/30 scale-105')
          : (isSortableDragging ? '' : (isDraftPage ? 'border-orange-400/30' : 'border-white/20'))
        }
        ${isDragging && !isSortableDragging ? (isDraftPage ? 'ring-2 ring-orange-400' : 'ring-2 ring-blue-400') : ''}
        ${page.status === 'draft_deleted' ? 'opacity-60' : ''}
      `}
      data-testid={`page-item-${page.id}`}
      data-page-dragging={isSortableDragging || isDragging ? "true" : undefined}
      data-page-index={index}
    >
      {/* Page Number and Drag Handle */}
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5">
            <PageNumberSwapDialog
              pageId={page.id}
              currentPageNumber={page.pageNumber}
              imageUrl={secureImageUrl}
              imageAlt={`Preview of page ${page.pageNumber}`}
              totalPages={totalPages}
              isPortraitViewport={isPortraitViewport}
              editingPageId={editingPageId}
              tempPageNumber={tempPageNumber}
              onStartEditingPageNumber={onStartEditingPageNumber}
              onCancelEditingPageNumber={onCancelEditingPageNumber}
              onManualPageChange={onManualPageChange}
            />
            {page.status === 'draft_deleted' && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-red-500 text-white font-semibold">
                DELETED
              </span>
            )}
          </div>
        </div>
        <div 
          className="cursor-grab active:cursor-grabbing text-white/80 hover:text-white hover:bg-white/30 p-1.5 rounded-md transition-all"
          style={{ touchAction: 'none' }}
          title="Drag to reorder"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="h-5 w-5" />
        </div>
      </div>
      
      {/* Page Image */}
      <div className="flex-1 w-full mb-2 overflow-hidden rounded">
        <img
          src={previewImageUrl}
          alt={page.title ?? ''}
          className="w-full h-full object-cover pointer-events-none"
          loading={index < 4 ? "eager" : "lazy"}
          decoding="async"
          sizes="220px"
          onError={(event) => {
            // Legacy local pages may not have a derivative; never fall back from a
            // failed Cloudinary thumbnail to a full-resolution protected asset.
            if (!page.thumbnailUrl) {
              const image = event.currentTarget;
              image.src = secureImageUrl;
              image.onerror = null;
            }
          }}
        />
      </div>
     
      {/* Action buttons - hidden on portrait screens; use drag-to-delete there */}
      <div className="page-card-actions flex justify-between items-center">
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            onClick={(e) => {
              e.stopPropagation();
              onMoveLeft(page.id);
            }}
            className="p-1 h-5 w-5 text-white hover:bg-white/20"
            title="Move page left"
            data-testid={`button-move-left-${page.id}`}
          >
            <ChevronLeft className="h-2 w-2" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={(e) => {
              e.stopPropagation();
              onMoveRight(page.id);
            }}
            className="p-1 h-5 w-5 text-white hover:bg-white/20"
            title="Move page right"
            data-testid={`button-move-right-${page.id}`}
          >
            <ChevronRight className="h-2 w-2" />
          </Button>
        </div>
        
        {allowDelete && (
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="destructive"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(page.id);
              }}
              className="p-1 h-5 w-5"
              title="Delete page"
              data-testid={`button-delete-${page.id}`}
            >
              <Trash2 className="h-2 w-2" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

// Sortable Pending Page Component
interface PendingPageUpload {
  tempId: string;
  tempUrl: string;
  thumbnailUrl?: string;
  title: string;
  pageNumber: number;
  pageType: string;
}

function SortablePendingPage({ 
  pendingPage,
  onDelete,
  onMoveLeft,
  onMoveRight,
  totalPages,
  isPortraitViewport,
  editingPageId,
  tempPageNumber,
  onStartEditingPageNumber,
  onCancelEditingPageNumber,
  onManualPageChange,
  aspectRatio,
  index,
  isDraggingToDelete = false,
  isOverDeleteZone = false,
}: {
  pendingPage: PendingPageUpload;
  onDelete: () => void;
  onMoveLeft: () => void;
  onMoveRight: () => void;
  totalPages: number;
  isPortraitViewport: boolean;
  editingPageId: string | null;
  tempPageNumber: number;
  onStartEditingPageNumber: (pageId: string, currentPageNumber: number) => void;
  onCancelEditingPageNumber: () => void;
  onManualPageChange: (pageId: string, newPageNumber: number) => void;
  aspectRatio?: number | null;
  index: number;
  isDraggingToDelete?: boolean;
  isOverDeleteZone?: boolean;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
    isOver,
  } = useSortable({ 
    id: pendingPage.tempId,
    // Keep pending and published pages on the same quick reorder animation.
    animateLayoutChanges: (args) => defaultAnimateLayoutChanges({ ...args, wasDragging: true }),
    transition: {
      duration: 180,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    },
  });

  const isBeingPulledIntoTrash = isDraggingToDelete && isOverDeleteZone;
  const sortableTransform = CSS.Transform.toString(transform);
  const cardStyle = {
    // Keep finger-following translation independent from the trash animation.
    transform: sortableTransform,
    scale: isBeingPulledIntoTrash ? 0.16 : 1,
    rotate: isBeingPulledIntoTrash ? '-9deg' : '0deg',
    opacity: isBeingPulledIntoTrash ? 0.22 : 1,
    transition: isDragging
      ? 'scale 160ms cubic-bezier(0.2, 0.8, 0.2, 1), rotate 160ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 160ms ease'
      : (transition || 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)'),
    willChange: isDragging ? 'transform, scale, rotate, opacity' : undefined,
    zIndex: isDragging ? 999 : 1,
    aspectRatio: aspectRatio || '3/4',
  };

  return (
    <div
      ref={setNodeRef}
      style={{ ...cardStyle, contentVisibility: 'auto' }}
       data-page-index={index}
      className={`border rounded-xl p-2 bg-slate-950/40 border-white/15 shadow-none w-full min-w-0 flex flex-col
        ${isDragging 
          ? 'ring-4 ring-orange-400/50' 
          : ''
        }
        ${isOver && !isDragging 
          ? 'ring-4 ring-blue-400/60 border-blue-400 shadow-xl shadow-blue-500/30 scale-105' 
          : isDragging ? '' : 'border-orange-300'
        }
      `}
    >
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5">
            <PageNumberSwapDialog
              pageId={pendingPage.tempId}
              currentPageNumber={pendingPage.pageNumber}
              imageUrl={pendingPage.tempUrl}
              imageAlt={`Preview of page ${pendingPage.pageNumber}`}
              totalPages={totalPages}
              isPortraitViewport={isPortraitViewport}
              editingPageId={editingPageId}
              tempPageNumber={tempPageNumber}
              onStartEditingPageNumber={onStartEditingPageNumber}
              onCancelEditingPageNumber={onCancelEditingPageNumber}
              onManualPageChange={onManualPageChange}
              accentClassName="hover:text-orange-300"
            />
            {!isPortraitViewport && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-orange-500 text-white font-semibold">
                UNSAVED
              </span>
            )}
          </div>
        </div>
        <div 
          {...attributes} 
          {...listeners} 
          className="cursor-grab active:cursor-grabbing hover:bg-orange-200 p-1.5 rounded-md transition-all"
          style={{ touchAction: 'none' }}
        >
          <GripVertical className="h-5 w-5 text-white" />
        </div>
      </div>
      <div className="flex-1 flex items-center justify-center overflow-hidden rounded mb-2">
        <img
          src={pendingPage.thumbnailUrl || pendingPage.tempUrl || ''}
          alt={pendingPage.title || ''}
          className="w-full h-full object-cover rounded"
          loading={index < 4 ? "eager" : "lazy"}
          decoding="async"
          sizes="220px"
          onError={(event) => {
            const image = event.currentTarget;
            image.src = pendingPage.tempUrl || '';
            image.onerror = null;
          }}
        />
      </div>
      
      {/* Action buttons - hidden on portrait screens; use drag-to-delete there */}
      <div className="page-card-actions flex justify-between items-center">
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            onClick={(e) => {
              e.stopPropagation();
              onMoveLeft();
            }}
            className="p-1 h-5 w-5 text-white hover:bg-white/20"
            title="Move page left"
            data-testid={`button-move-left-${pendingPage.tempId}`}
          >
            <ChevronLeft className="h-2 w-2" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={(e) => {
              e.stopPropagation();
              onMoveRight();
            }}
            className="p-1 h-5 w-5 text-white hover:bg-white/20"
            title="Move page right"
            data-testid={`button-move-right-${pendingPage.tempId}`}
          >
            <ChevronRight className="h-2 w-2" />
          </Button>
        </div>
        
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="destructive"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            className="p-1 h-5 w-5"
            title="Delete page"
            data-testid={`button-delete-${pendingPage.tempId}`}
          >
            <Trash2 className="h-2 w-2" />
          </Button>
        </div>
      </div>
    </div>
  );
}

function MobileDeleteDropZone({ isOver }: { isOver: boolean }) {
  const { setNodeRef } = useDroppable({ id: MOBILE_DELETE_DROP_ZONE_ID });

  return (
    <div
      ref={setNodeRef}
      className={`portrait-delete-drop-zone ${isOver ? 'is-over' : ''}`}
      role="button"
      aria-label="Drop page here to delete"
      data-testid="mobile-delete-drop-zone"
    >
      <Trash2 className="h-5 w-5" />
      <span>DELETE</span>
    </div>
  );
}


  const hasOrganizationContext = Boolean(localStorage.getItem("activeOrganizationId"));
  if (!user) {
    return <LoadingSplash />;
  }
  if (user.userType !== "school" && !hasOrganizationContext) {
    return <div className="p-4">Access denied. Organization administrators only.</div>;
  }

  if (isLoading) {
    return <LoadingSplash />;
  }

  const loadError = yearbookError as (Error & { status?: number }) | null;
  const isMissingYearbook = loadError?.status === 404;
  const loadErrorMessage = loadError?.message || "We couldn't load this yearbook. Please try again.";

  if (yearbookError) {
    return (
      <div className="min-h-screen bg-[#07152f] flex items-center justify-center p-4">
        <Card className="max-w-md w-full bg-slate-950/40 border border-white/15">
          <CardHeader>
            <CardTitle className="text-xl text-white flex items-center gap-2">
              <Home className="h-6 w-6 text-purple-400" />
              {isMissingYearbook ? "Yearbook unavailable" : "Unable to load yearbook"}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <p className="text-white/70 text-sm">
              {isMissingYearbook
                ? `We couldn't load the ${year} yearbook. Return to Yearbooks to choose another year.`
                : loadErrorMessage}
            </p>
            <Button
              onClick={handleBackNavigation}
              variant="outline"
              className="w-full bg-white/10 border-white/20 text-white"
              data-testid="button-back-to-yearbooks"
            >
              <Home className="h-4 w-4 mr-2" />
              Back to Yearbooks
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }
  return (
    <div className="min-h-screen bg-[#07152f] text-white">
      <div className="min-h-screen">
      <header className="bg-[#0b1d3a] border-b border-white/10 relative">
        <div className="mx-auto px-2 sm:px-4 lg:px-8 xl:px-12 2xl:px-16 relative z-10">
          <div className="flex flex-row justify-between items-center py-2 sm:py-0 h-14 sm:h-16 gap-2">
            <div className="flex items-center min-w-0 flex-1 sm:flex-initial">
              <div className="hidden sm:flex items-center">
                <Button
                  variant="ghost"
                  onClick={handleBackNavigation}
                   className="mr-2 text-white/80 hover:text-white hover:bg-white/10"
                  data-testid="button-back"
                >
                  <ArrowLeft className="h-4 w-4 mr-2" />
                  Back
                </Button>
              </div>
              
              {/* Mobile back button */}
              <Button
                variant="ghost"
                onClick={handleBackNavigation}

                className="sm:hidden mr-2 text-white/80 hover:text-white hover:bg-white/10"
                size="sm"
                data-testid="button-mobile-back"
              >
                <ArrowLeft className="h-4 w-4" />
              </Button>
              
              <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center">
                <BookOpen className="text-white h-4 w-4" />
              </div>
              <div className="ml-3">
                <h1 className="text-sm sm:text-xl font-semibold text-white whitespace-nowrap">
                  <span className="hidden sm:inline">Publication Manager - {school?.name} </span>
                  <span className="sm:hidden">{year} Publication</span>
                  <span className="hidden sm:inline">{year}</span>
                </h1>
                <p className="hidden sm:block text-sm text-white/80">
                  {yearbook?.isPublished ? "Published" : "Draft"} • {yearbook?.pages?.length || 0} pages
                  {hasUnsavedChanges && (
                    <span className="ml-2 text-orange-300">• Unsaved changes</span>
                  )}
                </p>
              </div>
            </div>
            
            <div className="flex items-center space-x-2">
              {/* Notification Bell */}
              <div className="relative">
                <Button 
                  variant="ghost" 
                  size="sm" 
                  onClick={() => { setShowNotifications((open) => !open); setShowHamburgerMenu(false); }}
                  className="relative text-white/80 hover:text-white hover:bg-white/10"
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
              
              {/* Hamburger Menu */}
              <div className="relative">
                <Button 
                  variant="ghost" 
                  size="sm" 
                  onClick={() => { setShowHamburgerMenu((open) => !open); setShowNotifications(false); }}
                  className="text-white/80 hover:text-white hover:bg-white/10 p-2 rounded-lg border border-white/10"
                  data-testid="button-hamburger-menu"
                >
                  <Menu className="h-5 w-5" />
                </Button>
              </div>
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
      {showHamburgerMenu && (
        <div className="hamburger-dropdown fixed top-16 right-4 w-48 bg-[#0b1d3a] border border-white/10 rounded-lg shadow-xl z-[999999]">
          <div className="py-1">
            <button
              className="flex items-center w-full px-4 py-2 text-sm text-white hover:bg-white/10 transition-colors"
              onClick={() => {
                setShowHamburgerMenu(false);
                setLocation("/school-dashboard");
              }}
              data-testid="menu-home"
            >
              <Home className="h-4 w-4 mr-3" />
              Home
            </button>
            <button
              className="flex items-center w-full px-4 py-2 text-sm text-white hover:bg-white/10 transition-colors"
              onClick={() => {
                setShowHamburgerMenu(false);
                setLocation("/orgsettings");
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
            <div className=""></div>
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

      <div className="w-full max-w-[1920px] mx-auto px-4 sm:px-6 xl:px-8 2xl:px-10 py-8">
        {/* Top Operations Panel - Horizontal */}
        <div className="bg-slate-950/40 border border-white/15 shadow-none rounded-xl p-4 mb-6">
          <div className="flex flex-col gap-4">
          <div className="flex flex-col lg:flex-row lg:items-center gap-4">
            {/* Publishing Checklist - Horizontal */}
            <div className="flex flex-col lg:flex-row lg:items-center lg:flex-1 gap-4 [@media(max-width:767px)_and_(orientation:portrait)]:hidden">
              <h3 className="font-semibold text-white lg:w-40 flex-shrink-0">Publishing Checklist</h3>
              
              <div className="flex flex-col sm:flex-row gap-3 lg:flex-1">
                <div className="flex items-center space-x-2">
                  <div className={`w-4 h-4 rounded-full flex items-center justify-center ${
                    yearbook?.pages?.some(p => p.pageType === "front_cover") ? "bg-white/80" : "bg-white/20"
                  }`}>
                    {yearbook?.pages?.some(p => p.pageType === "front_cover") && (
                      <div className="w-2 h-2 bg-white rounded-full"></div>
                    )}
                  </div>
                  <span className={`text-sm ${
                    yearbook?.pages?.some(p => p.pageType === "front_cover") ? "text-white" : "text-white/60"
                  }`}>
                    Front cover
                  </span>
                </div>
                
                <div className="flex items-center space-x-2">
                  <div className={`w-4 h-4 rounded-full flex items-center justify-center ${
                    yearbook?.pages?.some(p => p.pageType === "back_cover") ? "bg-white/80" : "bg-white/20"
                  }`}>
                    {yearbook?.pages?.some(p => p.pageType === "back_cover") && (
                      <div className="w-2 h-2 bg-white rounded-full"></div>
                    )}
                  </div>
                  <span className={`text-sm ${
                    yearbook?.pages?.some(p => p.pageType === "back_cover") ? "text-white" : "text-white/60"
                  }`}>
                    Back cover
                  </span>
                </div>

                {!BETA_VERSION && (
                  <div className="flex items-center space-x-2">
                    <div className={`w-4 h-4 rounded-full flex items-center justify-center ${
                      yearbook?.price && Number(yearbook.price) >= 1000 && Number(yearbook.price) <= 250000 ? "bg-white/80" : "bg-white/20"
                    }`}>
                      {yearbook?.price && Number(yearbook.price) >= 1000 && Number(yearbook.price) <= 250000 && (
                        <div className="w-2 h-2 bg-white rounded-full"></div>
                      )}
                    </div>
                    <span className={`text-sm ${
                      yearbook?.price && Number(yearbook.price) >= 1000 && Number(yearbook.price) <= 250000 ? "text-white" : "text-white/60"
                    }`}>
                      Price set
                    </span>
                  </div>
                )}
                
                <div className="text-xs text-white/60">
                  {canPublish 
                    ? "✓ Ready to publish!" 
                    : "Complete all items to enable publishing."
                  }
                </div>
              </div>
            </div>
            
            {/* Action Buttons - Horizontal */}
            <div className="flex flex-wrap gap-2 lg:flex-shrink-0">
              {yearbook?.isPublished ? (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    className="border border-white/10 bg-white/[0.03] text-white/45 shadow-none"
                    disabled
                    data-testid="button-publish-yearbook"
                  >
                    <Check className="mr-1 h-4 w-4" />
                    Published
                  </Button>

                </>
              ) : (
                <Button
                  size="sm"
                  className="bg-white/10 border border-white/20 text-white shadow-none transition-colors hover:bg-white/15 hover:border-white/30"
                  onClick={() => setShowPublishConfirmDialog(true)}
                  disabled={isUploading || !canPublish || publishMutation.isPending}
                  data-testid="button-publish-yearbook"
                >
                  <Publish className="h-4 w-4 mr-1" />
                  Publish
                </Button>
              )}

              <Button
                size="sm"
                variant="outline"
                className="bg-white/5 border border-white/15 text-white shadow-none transition-colors hover:bg-white/10 hover:border-white/30"
                onClick={() => setShowSettingsDialog(true)}
                data-testid="button-open-settings"
              >
                <Settings className="h-4 w-4 mr-1" />
                Settings
              </Button>
            </div>
          </div>
            
            {/* Statistics - Horizontal */}
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm border-t border-white/20 pt-3">
              <div className="flex items-center gap-2">
                <span className="text-white/80">Pages:</span>
                <span className="text-white font-medium">{yearbook?.pages?.length || 0}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-white/80">TOC:</span>
                <span className="text-white font-medium">{yearbook?.tableOfContents?.length || 0}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-white/80">Status:</span>
                <span className="text-white/80 font-medium">
                  {yearbook?.isPublished ? "Published" : "Draft"}
                </span>
              </div>
              {yearbook?.isPublished && (
                <div className="flex items-center gap-2">
                  {isAutoSaving ? (
                    <>
                      <div className="w-2 h-2 bg-blue-400 rounded-full animate-pulse"></div>
                      <span className="text-blue-400 text-xs">Saving…</span>
                    </>
                  ) : hasUnsavedChanges ? (
                    <>
                      <div className="w-2 h-2 bg-orange-400 rounded-full"></div>
                      <span className="text-orange-400 text-xs">Changes queued</span>
                    </>
                  ) : (
                    <>
                      <div className="w-2 h-2 bg-green-400 rounded-full"></div>
                      <span className="text-green-400 text-xs">Saved</span>
                    </>
                  )}
                </div>
              )}
              {lastAutoSaved && (
                <div className="flex items-center gap-1 text-xs text-white/60">
                  <span>Auto-saved:</span>
                  <span>{new Date(lastAutoSaved).toLocaleTimeString()}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row gap-6 min-w-0 [@media(max-width:767px)_and_(orientation:portrait)]:contents">
          {/* Left Sidebar - Price Management & Table of Contents */}
          <div className="w-full lg:w-56 flex-shrink-0 space-y-6 [@media(max-width:767px)_and_(orientation:portrait)]:contents">
            {/* Price Management Card */}
            <div className={`relative [@media(max-width:767px)_and_(orientation:portrait)]:order-3 bg-slate-950/40 border border-white/15 rounded-xl shadow-none p-4 lg:p-6 ${BETA_VERSION ? "pointer-events-none" : ""}`}>
              {BETA_VERSION && (
                <div className="absolute inset-0 rounded-lg bg-black/40 backdrop-blur-sm flex flex-col items-center justify-center z-10 gap-1">
            
                  <p className="text-xs text-white/60 text-center px-2"></p>
                </div>
              )}
              <div className="[@media(min-width:768px)_or_(orientation:landscape)]:hidden mb-4 border-b border-white/20 pb-4">
                <h3 className="font-semibold text-white mb-3">Publishing Checklist</h3>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className={yearbook?.pages?.some(p => p.pageType === "front_cover") ? "text-white" : "text-white/60"}>● Front cover</div>
                  <div className={yearbook?.pages?.some(p => p.pageType === "back_cover") ? "text-white" : "text-white/60"}>● Back cover</div>
                  {!BETA_VERSION && <div className={yearbook?.price && Number(yearbook.price) >= 1000 && Number(yearbook.price) <= 250000 ? "text-white" : "text-white/60"}>● Price set</div>}
                  <div className="col-span-2 text-white/60">{canPublish ? "✓ Ready to publish!" : "Complete all items to enable publishing."}</div>
                </div>
              </div>
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-semibold text-white flex items-center gap-2">
                  <Wallet className="h-4 w-4" />
                  Pricing
                </h3>
              </div>
              
              <div className="space-y-3">
                {isEditingPrice ? (
                  <div className="space-y-3">
                    <div>
                      <Label htmlFor="price-input" className="text-white/80 text-xs">
                        Price (NGN)
                      </Label>
                      <div className="relative">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-white/60">₦</span>
                        <Input
                          id="price-input"
                          type="number"
                          step="0.01"
                          min="1000"
                          max="250000"
                          value={priceInput}
                          onChange={(e) => setPriceInput(e.target.value)}
                          className="pl-7 bg-white/10 border-white/30 text-white"
                          data-testid="input-yearbook-price"
                        />
                      </div>
                      <p className="text-xs text-white/60 mt-1">
                        Range: ₦1,000 – ₦250,000
                      </p>
                    </div>

                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        onClick={() => {
                          const price = parseFloat(priceInput);
                          if (isNaN(price) || price < 1000 || price > 250000) {
                            toast({
                              className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
                              title: "Invalid price",
                              description: "Price must be between ₦1,000 and ₦250,000",
                              variant: "destructive",
                            });
                            return;
                          }
                          
                          // Show confirmation dialog for any price change
                          setShowPriceConfirmDialog(true);
                        }}
                        disabled={updatePriceMutation.isPending}
                        className="flex-1"
                        data-testid="button-save-price"
                      >
                        <Check className="h-3 w-3 mr-1" />
                        Save
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setPriceInput(yearbook?.price ? Number(yearbook.price).toFixed(2) : "");
                          setIsEditingPrice(false);
                        }}
                        className="flex-1 bg-slate-950/40 border-white/15 text-white hover:bg-white/10 hover:text-white"
                      >
                        <X className="h-3 w-3 mr-1" />
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="flex items-baseline justify-between mb-3">
                      <span className="text-2xl font-bold text-white">
                        {(pendingPrice ?? yearbook?.price) ? formatNGN(Number(pendingPrice ?? yearbook?.price)) : "Not Set"}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setIsEditingPrice(true)}
                        className="h-7 px-2 text-white/80 hover:text-white"
                        data-testid="button-edit-price"
                      >
                        <Edit className="h-3 w-3" />
                      </Button>
                    </div>
                    
                    {priceHistory && priceHistory.length > 0 && (
                      <div className="border-t border-white/20 pt-3">
                        <p className="text-xs text-white/60 mb-2">Price History</p>
                        <div className="space-y-1 max-h-32 overflow-y-auto">
                          {priceHistory.slice(0, 3).map((history: any, index: number) => (
                            <div key={index} className="text-xs text-white/70">
                              <div className="flex justify-between">
                                <span>{formatNGN(Number(history.oldPrice))} → {formatNGN(Number(history.newPrice))}</span>
                              </div>
                              <div className="text-white/50">
                                {new Date(history.changedAt).toLocaleDateString()}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Table of Contents Card */}
            <div className="[@media(max-width:767px)_and_(orientation:portrait)]:order-4 flex h-[32rem] max-h-[32rem] min-h-0 flex-col overflow-hidden rounded-xl border border-white/15 bg-slate-950/40 p-4 shadow-none lg:p-5">
              <div className="mb-3 flex shrink-0 items-center justify-between gap-3">
                <h3 className="font-semibold text-white">Table of Contents</h3>
                <Button
                  
                  className="h-8 w-8 bg-blue-600 p-0 text-white hover:bg-blue-700"
                  size="sm"
                  onClick={() => setShowTOCDialog(true)}
                  data-testid="button-add-toc-item"
                >
                  <Plus className="h-4 w-4 text-white" />
                </Button>
              </div>

              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain pr-1">
              {/* Existing TOC items */}
              {yearbook?.tableOfContents?.map((item) => (
                <div key={item.id} className="rounded-lg border border-white/10 bg-transparent p-2.5">
                  {editingTOCId === item.id ? (
                    // Edit mode
                    <div className="space-y-2">
                      <Input
                        value={editingTOCData.title}
                        onChange={(e) => setEditingTOCData({ ...editingTOCData, title: e.target.value })}
                        placeholder="Title"
                        className="text-sm"
                      />
                      <div className="flex gap-2">
                        <Input
                          type="number"
                          min="1"
                          value={editingTOCData.pageNumber}
                          onChange={(e) => setEditingTOCData({ ...editingTOCData, pageNumber: parseInt(e.target.value) || 1 })}
                          className="text-xs w-20"
                        />
                      </div>
                      <div className="flex gap-1">
                        <Button
                          size="sm"
                          onClick={() => {
                            updateTOCMutation.mutate({ tocId: item.id, updates: editingTOCData });
                          }}
                          disabled={!editingTOCData.title || updateTOCMutation.isPending}
                        >
                          Save
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditingTOCId(null);
                            setEditingTOCData({ title: "", pageNumber: 1 });
                          }}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    // View mode
                    <div className="flex justify-between items-start">
                      <div className="flex-1">
                        <p className="font-medium text-sm text-white">{item.title}</p>
                        <p className="text-xs text-white/60">Content Page {item.pageNumber}</p>
                      </div>
                      <div className="flex gap-1 ml-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditingTOCId(item.id);
                            setEditingTOCData({
                              title: item.title,
                              pageNumber: item.pageNumber,
                            });
                          }}
                          className="p-1 h-6 w-6 bg-transparent border-transparent text-white/70 hover:bg-white/10 hover:text-white" 
                          title="Edit item"
                        >
                          <Edit className="h-3 w-3" />
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={() => deleteTOCMutation.mutate(item.id)}
                          disabled={deleteTOCMutation.isPending}
                          className="p-1 h-6 w-6"
                          title="Delete item"
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              ))}

              {/* Pending TOC items (for published yearbooks) */}
              {pendingTOCItems.map((item) => (
                <div key={item.tempId} className="p-3 border-2 bg-slate-950/40 border border-white/15 shadow-none
 rounded-xl">
                  <div className="flex justify-between items-start">
                    <div className="flex-1">
                      <p className="font-medium text-sm text-white">{item.title}</p>
                      <p className="text-xs text-gray-50">Content Page {item.pageNumber} (Pending)</p>
                    </div>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => {
                        setPendingTOCItems(prev => prev.filter(p => p.tempId !== item.tempId));
                        setPendingPublishedEdits(current => ({
                          ...current,
                          tocOperations: current.tocOperations.filter(operation => operation.tempId !== item.tempId),
                        }));
                        // The shared queue determines whether any other edits are still unsaved.
                      }}
                      className="p-1 h-6 w-6 ml-2"
                      title="Remove pending item"
                      disabled={isAutoSaving}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </div>
              ))}

              {(!yearbook?.tableOfContents || yearbook.tableOfContents.length === 0) && pendingTOCItems.length === 0 && (
                <p className="text-white/60 text-sm text-center py-4">No items added yet</p>
              )}
            </div>
          </div>
          </div>

          {/* Main Content Area */}
          <div className="flex-1 min-w-0 flex flex-col gap-6 [@media(max-width:767px)_and_(orientation:portrait)]:contents">

            {/* Live Preview Card */}
            <div className="[@media(max-width:767px)_and_(orientation:portrait)]:order-2 bg-slate-950/40 border border-white/15 shadow-none rounded-xl min-w-0 overflow-hidden">
              <div className="p-4 border-b border-white/20">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Eye className="h-4 w-4 text-white" />
                    <h2 className="text-base font-semibold text-white">Live Preview</h2>
                    {hasUnsavedChanges && (
                      <span className="text-xs px-2 py-0.5 rounded-full bg-yellow-500/30 border border-yellow-400/40 text-yellow-300">
                        Includes unsaved changes
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-white/60">How viewers will see this yearbook</span>
                </div>
              </div>
              <div className="p-4">
                {(() => {
                  const savedFrontCover = yearbook?.pages?.find(p => p.pageType === "front_cover");
                  const pendingFrontCover = pendingPageUploads.find(p => p.pageType === "front_cover");
                  const savedBackCover = yearbook?.pages?.find(p => p.pageType === "back_cover");
                  const pendingBackCover = pendingPageUploads.find(p => p.pageType === "back_cover");

                  const savedContent = (yearbook?.pages?.filter(p => p.pageType === "content") || []).map(p => ({
                    id: p.id,
                    imageUrl: getSecureImageUrl(p.imageUrl) || '',
                    thumbnailUrl: getSecureImageUrl(p.thumbnailUrl || p.imageUrl) || '',
                    pageType: p.pageType as string,
                    pageNumber: p.pageNumber,
                    isDraft: false,
                    label: `Page ${p.pageNumber}`,
                  }));
                  // In PDF mode, pending content is a raw PDF blob — can't be shown in <img>.
                  // Only include image-mode pending uploads in the preview.
                  const pendingContent = yearbook?.uploadType === "pdf"
                    ? []
                    : pendingPageUploads.filter(p => p.pageType === "content").map(p => ({
                        id: p.tempId,
                        imageUrl: p.tempUrl as string,
                        thumbnailUrl: (p.thumbnailUrl || p.tempUrl) as string,
                        pageType: p.pageType as string,
                        pageNumber: p.pageNumber as number,
                        isDraft: true,
                        label: `Page ${p.pageNumber} (Draft)`,
                      }));

                  const previewPages: Array<{ id: any; imageUrl: string; pageType: string; pageNumber: number; isDraft: boolean; label: string }> = [];

                  if (pendingFrontCover) {
                    previewPages.push({ id: pendingFrontCover.tempId, imageUrl: pendingFrontCover.tempUrl as string, pageType: "front_cover", pageNumber: 0, isDraft: true, label: "Front Cover (Draft)" });
                  } else if (savedFrontCover) {
                    previewPages.push({ id: savedFrontCover.id, imageUrl: getSecureImageUrl(savedFrontCover.imageUrl) || '', pageType: "front_cover", pageNumber: 0, isDraft: false, label: "Front Cover" });
                  }

                  const allContent = [...savedContent, ...pendingContent].sort((a, b) => a.pageNumber - b.pageNumber);
                  previewPages.push(...allContent);

                  if (pendingBackCover) {
                    previewPages.push({ id: pendingBackCover.tempId, imageUrl: pendingBackCover.tempUrl as string, pageType: "back_cover", pageNumber: 9999, isDraft: true, label: "Back Cover (Draft)" });
                  } else if (savedBackCover) {
                    previewPages.push({ id: savedBackCover.id, imageUrl: getSecureImageUrl(savedBackCover.imageUrl) || '', pageType: "back_cover", pageNumber: 9999, isDraft: false, label: "Back Cover" });
                  }

                  const aspectRatio = yearbook?.detectedAspectRatio || "3/4";

                  if (previewPages.length === 0) {
                    return (
                      <div className="flex flex-col items-center justify-center py-16 text-center">
                        <BookOpen className="h-12 w-12 text-white/30 mb-4" />
                        <p className="text-white/60 text-sm">No pages yet</p>
                        <p className="text-white/40 text-xs mt-1">Upload pages below to see the preview here</p>
                      </div>
                    );
                  }

                  const safeIndex = Math.min(previewCurrentIndex, previewPages.length - 1);
                  const currentPreviewPage = previewPages[safeIndex];

                  return (
                    <div className="flex flex-col items-center gap-4">
                      <div className="flex items-center justify-center w-full min-w-0 gap-4">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setPreviewCurrentIndex(Math.max(0, safeIndex - 1))}
                          disabled={safeIndex === 0}
                          className="flex-shrink-0 bg-white/10 hover:bg-white/20 text-white border border-white/20 rounded-full p-2"
                        >
                          <ChevronLeft className="h-5 w-5" />
                        </Button>

                        <div className="flex flex-col items-center gap-2">
                          {currentPreviewPage.isDraft && (
                            <span className="text-xs px-2 py-0.5 rounded-full bg-yellow-500/30 border border-yellow-400/40 text-yellow-300">
                              Draft — Not yet saved
                            </span>
                          )}
                          <div
                            className="relative border border-white/20 rounded shadow-2xl overflow-hidden bg-black/20"
                            style={{ aspectRatio, width: "min(200px, 30vw)" }}
                          >
                            <img
                              src={currentPreviewPage.imageUrl}
                              alt={currentPreviewPage.label}
                              className="w-full h-full object-contain"
                              draggable={false}
                            />
                          </div>
                          <p className="text-sm text-white/70">{currentPreviewPage.label}</p>
                          <p className="text-xs text-white/40">{safeIndex + 1} / {previewPages.length}</p>
                        </div>

                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setPreviewCurrentIndex(Math.min(previewPages.length - 1, safeIndex + 1))}
                          disabled={safeIndex === previewPages.length - 1}
                          className="flex-shrink-0 bg-white/10 hover:bg-white/20 text-white border border-white/20 rounded-full p-2"
                        >
                          <ChevronRight className="h-5 w-5" />
                        </Button>
                      </div>

                      {previewPages.length > 1 && (
                        <div
                          ref={previewThumbsRef}
                          className="flex w-full min-w-0 max-w-full gap-2 overflow-x-auto pb-1 px-1 [&::-webkit-scrollbar]:hidden"
                          style={{
                            scrollbarWidth: 'none',
                            msOverflowStyle: 'none',
                            scrollSnapType: 'x mandatory',
                            WebkitOverflowScrolling: 'touch',
                          }}
                        >
                          {previewPages.map((page, idx) => (
                            <button
                              key={page.id}
                              onClick={() => setPreviewCurrentIndex(idx)}
                              title={page.label}
                              className={`flex-shrink-0 border-2 rounded overflow-hidden transition-all duration-150 ${idx === safeIndex ? 'border-blue-400 scale-110 shadow-lg' : 'border-white/20 hover:border-white/50 opacity-70 hover:opacity-100'}`}
                              style={{ width: 44, aspectRatio, scrollSnapAlign: 'center' }}
                            >
                              <img src={page.thumbnailUrl || page.imageUrl} alt={page.label} className="w-full h-full object-cover" draggable={false} loading="lazy" decoding="async" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>

            <div className="[@media(max-width:767px)_and_(orientation:portrait)]:order-1 bg-slate-950/40 border border-white/15 shadow-none rounded-xl flex flex-col min-w-0 overflow-hidden">
              <div className="p-4 border-b border-white/20 flex-shrink-0">
                <div className="flex justify-between items-center">
                  <h2 className="text-base font-semibold text-white">Yearbook Pages</h2>
                  
                </div>
              </div>
              <div className="flex-1 min-w-0">

              {/* Cover Pages - Only show in image upload mode */}
              {yearbook?.uploadType !== "pdf" && (
              <div className="p-4">
                <div className="grid grid-cols-2 gap-3 mb-4">
                  {/* Front Cover */}
                  <div className="border-2 border-dashed border-white/30 rounded-lg p-3 text-center">
                    <div className="mb-2">
                      <FileText className="h-5 w-5 text-white/60 mx-auto mb-1" />
                      <h3 className="text-sm font-medium text-white">Front Cover</h3>
                      <p className="text-xs text-white/80">Required</p>
                    </div>
                    
                    {getCoverImageUrl("front_cover") ? (
                      <div>
                        <img
                          src={getSecureImageUrl(getCoverImageUrl("front_cover")) || ''}
                          alt="Front Cover"
                          className="w-full h-auto max-h-64 object-contain rounded mb-2 pointer-events-none"
                        />
                        <div className="flex justify-center">
                          <Button
                            className={yearbook?.isPublished ? "hidden" : "text-red-500 bg-white-700 backdrop-blur-lg border border-red-500 shadow-2xl cursor-pointer transition-all hover:bg-red-410 hover:scale-105"}
                            size="sm"
                            variant="destructive"
                            onClick={() => {
                              const frontCover = yearbook.pages.find(p => p.pageType === "front_cover");
                              if (frontCover) {
                                deletePageMutation.mutate(frontCover.id);
                              }
                            }}
                            data-testid="button-delete-front-cover"
                          >
                            <Trash2 className="h-3 w-3 mr-1" />
                          
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button
                        
                       className={yearbook?.isPublished ? "hidden" : "h-10 w-10 px-0 sm:w-auto sm:px-4 bg-blue-600 hover:bg-blue-700 text-white"}
                        onClick={() => {
                          setSelectedPageType("front_cover");
                          setShowUploadDialog(true);
                        }}
                        data-testid="button-upload-front-cover" aria-label="Upload front cover" title="Upload front cover"
                      >
                        <Upload className="h-4 w-4 sm:mr-2 text-blue-50" aria-hidden="true" />
                        <span className="hidden sm:inline">Upload Front Cover</span>
                      </Button>
                    )}
                  </div>

                  {/* Back Cover */}
                  <div className="border-2 border-dashed border-white/30 rounded-lg p-3 text-center">
                    <div className="mb-2">
                      <FileText className="h-5 w-5 text-white/60 mx-auto mb-1" />
                      <h3 className="text-sm font-medium text-white">Back Cover</h3>
                      <p className="text-xs text-white/80">Required</p>
                    </div>
                    
                    {getCoverImageUrl("back_cover") ? (
                      <div>
                        <img
                          src={getSecureImageUrl(getCoverImageUrl("back_cover")) || ''}
                          alt="Back Cover"
                          className="w-full h-auto max-h-64 object-contain rounded mb-2"
                        />
                        <div className="flex justify-center">
                          <Button
                            className={yearbook?.isPublished ? "hidden" : "text-red-500 bg-white-700 backdrop-blur-lg border border-red-500 shadow-2xl cursor-pointer transition-all hover:bg-red-410 hover:scale-105"}
                            size="sm"
                            variant="destructive"
                            onClick={() => {
                              const backCover = yearbook.pages.find(p => p.pageType === "back_cover");
                              if (backCover) {
                                deletePageMutation.mutate(backCover.id);
                              }
                            }}
                            data-testid="button-delete-back-cover"
                          > <Trash2 className="h-3 w-3 mr-1 text-center" /> 
 </Button>
                        </div>
                      </div>
                    ) : (
                      <Button
                        className={yearbook?.isPublished ? "hidden" : "h-10 w-10 px-0 sm:w-auto sm:px-4 bg-blue-600 hover:bg-blue-700 text-white"}
                        onClick={() => {
                          setSelectedPageType("back_cover");
                          setShowUploadDialog(true);
                        }}
                        data-testid="button-upload-back-cover" aria-label="Upload back cover" title="Upload back cover"
                      >
                        <Upload className="h-4 w-4 sm:mr-2 text-blue-50" aria-hidden="true" />
                        <span className="hidden sm:inline">Upload Back Cover</span>
                      </Button>
                    )}
                  </div>
                </div>
              </div>
              )}

                {/* Content Pages */}
                <div className="p-4 sm:p-6">
                  <h3 className="font-medium text-white mb-4">Content Pages</h3>
                  
                  {/* Image Upload Mode: Drag-and-drop multi-image management */}
                  {yearbook?.uploadType !== "pdf" && (
                  <>
                  {/* Page Management Instructions */}
                  <div className="bg-white/[0.03] border border-white/10 rounded-lg p-3 mb-4">
                    <div className="flex items-center justify-between">
                      <div className="flex-1">
                        <p className="text-sm text-white mb-1 font-medium">Page Organization</p>
                        <p className="text-xs text-white/60">
                          {yearbook?.isPublished ? "Drag and drop pages to rearrange them. Edit the table of contents separately." : "Drag and drop pages to reorder them, or click preview to view a page and delete to remove it."}
                        </p>
                      </div>
                      {!yearbook?.isPublished && (yearbook?.pages?.filter(p => p.pageType === "content").length || 0) > 0 && (
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => setShowDeleteAllPagesDialog(true)}
                          className="bg-red-500/80 hover:bg-red-600 border border-red-400 ml-4"
                          data-testid="button-delete-all-pages"
                        >
                          <Trash2 className="h-3 w-3 mr-1" />
                          Delete All
                        </Button>
                      )}
                    </div>
                  </div>
                  
                  {/* Drag and Drop Grid Layout */}
                  <DndContext
                    sensors={sensors}
                    collisionDetection={collisionDetectionStrategy}
                    onDragStart={handleDragStart}
                    onDragOver={handleDragOver}
                    onDragEnd={handleDragEnd}
                    onDragCancel={handleDragCancel}
                    measuring={measuringConfig}
                    autoScroll={autoScrollConfig}
                  >
                    <div className={`portrait-grid-layout ${isPortraitViewport ? 'portrait-grid-layout--portrait' : ''}`}>
                      <SortableContext
                      items={contentPageIds}
                      strategy={rectSortingStrategy}
                    >
                      <div

                        className={'pages-grid grid grid-cols-[repeat(auto-fill,minmax(min(100%,220px),1fr))] gap-4 p-4 justify-items-stretch ' + (isPortraitViewport ? 'portrait-grid' : '')}
                        style={{ touchAction: 'pan-y' }}
                        data-testid="pages-grid"
                      >
                        {contentPageItems.map((item, index) => (
                          item.type === 'published' ? (
                            <SortablePage
                              key={item.id}
                              page={item.data}
                              index={index}
                              onDelete={(pageId: string) => deletePageMutation.mutate(pageId)}
                              allowDelete={!yearbook?.isPublished}
                              reorderPending={swapPagesMutation.isPending}
                              totalPages={contentPageItems.length}
                              isPortraitViewport={isPortraitViewport}
                              isDragging={activePageId === item.id}
                              isOverDeleteZone={isOverDeleteZone}
                              editingPageId={editingPageId}
                              tempPageNumber={tempPageNumber}
                              onStartEditingPageNumber={startEditingPageNumber}
                              onCancelEditingPageNumber={cancelEditingPageNumber}
                              onManualPageChange={handleManualPageChange}
                              onMoveLeft={handleMovePageLeft}
                              onMoveRight={handleMovePageRight}
                              aspectRatio={yearbook?.detectedAspectRatio || null}
                            />
                          ) : (
                            <SortablePendingPage
                              key={item.id}
                              pendingPage={item.data}
                              totalPages={contentPageItems.length}
                              index={index}
                              isPortraitViewport={isPortraitViewport}
                              isDraggingToDelete={activePageId === item.id}
                              isOverDeleteZone={isOverDeleteZone}
                              editingPageId={editingPageId}
                              tempPageNumber={tempPageNumber}
                              onStartEditingPageNumber={startEditingPageNumber}
                              onCancelEditingPageNumber={cancelEditingPageNumber}
                              onManualPageChange={handleManualPageChange}
                              onDelete={() => handleDeletePendingPage(item.data.tempId)}
                              aspectRatio={yearbook?.detectedAspectRatio || null}
                            />
                          )
                        ))}

                        {!yearbook?.isPublished && (
                        <div className="border-2 border-dashed border-white/30 rounded-lg p-4 flex items-center justify-center w-full min-w-0" style={{ aspectRatio: yearbook?.detectedAspectRatio || '3/4' }}>
                          <Button
                            variant="ghost"
                            onClick={() => { setSelectedPageType("content"); setShowUploadDialog(true); }}
                            className="flex flex-col items-center h-full w-full hover:bg-white/10 transition-all duration-200"
                            data-testid="button-add-page"
                          >
                            <Plus className="h-8 w-8 text-white/60 mb-2" />
                            <span className="text-sm text-white/80">Add Page</span>
                          </Button>
                        </div>
                        )}
                      </div>
                      </SortableContext>
                      {isPortraitViewport && !yearbook?.isPublished && (
                        <MobileDeleteDropZone isOver={isOverDeleteZone} />
                      )}
                    </div>
                  </DndContext>
                  </>
                  )}
                  
                  {/* PDF Upload Mode: Single PDF upload with auto-extraction */}
                  {yearbook?.uploadType === "pdf" && (
                  <>
                  <div className="bg-slate-950/40 border border-white/15 rounded-lg p-3 mb-4">
                    <p className="text-sm text-white/80 mb-1 font-medium">PDF Upload Mode</p>
                    <p className="text-xs text-white/60">
                      Your PDF pages are extracted individually. Drag content pages to rearrange them; the front and back covers remain assigned as covers.
                    </p>
                  </div>
                  
                  {/* Show the initial PDF upload prompt only until a PDF batch exists. */}
                  {!yearbook?.isPublished && !yearbook?.pages?.some(page => !!page.pdfUploadBatchId) && (
                    <div className="border-2 border-dashed border-white/30 rounded-lg p-8 text-center">
                      <FileText className="h-12 w-12 text-white/60 mx-auto mb-4" />
                      <h4 className="font-medium text-white mb-2">Upload Complete Yearbook PDF</h4>
                      <p className="text-sm text-white/60 mb-4">Select a PDF file containing all yearbook pages (including covers)</p>
                      <Button
                        className="text-blue-50 bg-blue-500/40 backdrop-blur-lg border border-blue-500 shadow-2xl cursor-pointer transition-all hover:bg-blue-410 hover:scale-105"
                        onClick={() => {
                          setSelectedPageType("content");
                          setShowUploadDialog(true);
                        }}
                        data-testid="button-upload-pdf"
                      >
                        <Upload className="h-4 w-4 mr-2" />
                        Upload PDF File
                      </Button>
                    </div>
                  )}
                  
                  {/* Extracted PDF pages: use the same sortable page manager as image uploads */}
                  {yearbook?.pages && yearbook.pages.length > 0 && (
                  <div className="mt-6">
                    <div className="flex items-center justify-between mb-4">
                      <div>
                        <h4 className="font-medium text-white">Extracted Pages ({yearbook.pages.length})</h4>
                        <p className="text-xs text-white/60 mt-1">Drag a content page to change its position. Covers stay in their cover slots.</p>
                      </div>
                      {!yearbook?.isPublished && yearbook.pages.some(p => p.pdfUploadBatchId) && (
                        <Button
                          variant="destructive"
                          size="sm"
                          onClick={() => {
                            const pdfBatchId = yearbook.pages.find(p => p.pdfUploadBatchId)?.pdfUploadBatchId;
                            if (pdfBatchId) {
                              setPdfBatchIdToDelete(pdfBatchId);
                              setShowDeletePdfDialog(true);
                            }
                          }}
                          disabled={deletePdfBatchMutation.isPending}
                          className="bg-red-500/80 hover:bg-red-600 border border-red-400"
                          data-testid="button-delete-pdf-batch"
                        >
                          <Trash2 className="h-3 w-3 mr-1" />
                          {deletePdfBatchMutation.isPending ? "Deleting..." : "Delete Entire PDF"}
                        </Button>
                      )}
                    </div>
                    <DndContext
                      sensors={sensors}
                      collisionDetection={collisionDetectionStrategy}
                      onDragStart={handleDragStart}
                      onDragOver={handleDragOver}
                      onDragEnd={handleDragEnd}
                      onDragCancel={handleDragCancel}
                      measuring={measuringConfig}
                      autoScroll={autoScrollConfig}
                    >
                      <div className={`portrait-grid-layout ${isPortraitViewport ? 'portrait-grid-layout--portrait' : ''}`}>
                        <SortableContext items={contentPageIds} strategy={rectSortingStrategy}>
                          <div

                            className={'pages-grid grid grid-cols-[repeat(auto-fill,minmax(min(100%,220px),1fr))] gap-4 p-4 justify-items-stretch ' + (isPortraitViewport ? 'portrait-grid' : '')}
                            style={{ touchAction: 'pan-y' }}
                            data-testid="pdf-pages-grid"
                          >
                            {contentPageItems.map((item, index) => (
                              <SortablePage
                                key={item.id}
                                page={item.data}
                                index={index}
                                onDelete={(pageId: string) => deletePageMutation.mutate(pageId)}
                                allowDelete={!yearbook?.isPublished}
                                reorderPending={swapPagesMutation.isPending}
                                totalPages={contentPageItems.length}
                                isPortraitViewport={isPortraitViewport}
                                isDragging={activePageId === item.id}
                                isOverDeleteZone={isOverDeleteZone}
                                editingPageId={editingPageId}
                                tempPageNumber={tempPageNumber}
                                onStartEditingPageNumber={startEditingPageNumber}
                                onCancelEditingPageNumber={cancelEditingPageNumber}
                                onManualPageChange={handleManualPageChange}
                                onMoveLeft={handleMovePageLeft}
                                onMoveRight={handleMovePageRight}
                                aspectRatio={yearbook?.detectedAspectRatio || null}
                              />
                            ))}
                          </div>
                        </SortableContext>
                        {isPortraitViewport && !yearbook?.isPublished && <MobileDeleteDropZone isOver={isOverDeleteZone} />}
                      </div>
                    </DndContext>
                  </div>
                  )}
                  </>
                  )}
                </div>
              </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Upload Dialog */}
      <Dialog open={showUploadDialog} onOpenChange={(open) => {
        // Dismissal (X, Escape, or backdrop) only hides the dialog. It must not
        // cancel a server-side PDF conversion that may already be underway.
        setShowUploadDialog(open);
      }}>
        <DialogContent
          className="bg-slate-950/40 border border-white/15 shadow-none flex flex-col max-h-[90vh] overflow-hidden
">
          <DialogHeader>
            <DialogTitle className="text-white">
              Upload {selectedPageType === "front_cover" ? "Front Cover" : 
                      selectedPageType === "back_cover" ? "Back Cover" : "Content Page"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="shrink-0">
              <Label htmlFor="file-upload" className="text-white/80">
                Select {selectedPageType === "content" ? "Image or PDF File" : "Image File"}{selectedPageType === "content" ? "s (multiple allowed)" : ""}
              </Label>
              <Input
                className="bg-slate-950/40 border border-white/15 text-white file:text-white placeholder:text-white/40 focus:border-white/30 focus:ring-white/10"
                id="file-upload"
                type="file"
                accept={selectedPageType === "content" ? "image/*,.pdf" : "image/*"}
                multiple={selectedPageType === "content"}
                onChange={handleFileUpload}
                disabled={isUploading}
              />
              <p className="text-xs text-white/50 mt-1">
                {selectedPageType === "content" 
                  ? "Select files to start uploading immediately. Click Upload Files after every file shows Complete."
                  : yearbook?.detectedAspectRatio
                    ? `Upload images for this yearbook (page ratio: ${yearbook.detectedAspectRatio}). Change ratio in Settings.`
                    : "Upload images for this yearbook. Set a page ratio in Settings for consistent sizing."
                }
              </p>
            </div>
            
            {/* Batch Progress Overview */}
            {isUploading && fileUploadProgress.size > 0 && (
              <div className="p-3 rounded-xl bg-slate-950/40 border border-white/15">
                <p className="text-sm font-medium text-white mb-2">
                  Uploading {Array.from(fileUploadProgress.values()).filter(f => f.status === 'completed').length} of {uploadingFiles.length} files 
                  ({Math.round(Array.from(fileUploadProgress.values()).reduce((sum, f) => sum + f.progress, 0) / uploadingFiles.length)}%)
                </p>
              </div>
            )}
            
            {/* All uploads complete message */}
            {!isUploading && fileUploadProgress.size > 0 && Array.from(fileUploadProgress.values()).every(f => f.status === 'completed') && (
              <div className="p-3 rounded-xl bg-slate-950/40 border border-white/15 flex items-center gap-2">
                <Check className="h-5 w-5 text-white/70" />
                <p className="text-sm font-medium text-white/80">
                  All files uploaded successfully!
                </p>
              </div>
            )}
            
            {uploadingFiles.length > 0 && (
              <div className="space-y-2 min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
                {uploadingFiles.map((file, index) => {
                  const fileId = Array.from(fileUploadProgress.entries()).find(([_, info]) => info.file === file)?.[0];
                  const progress = fileId ? fileUploadProgress.get(fileId) : null;
                  
                  return (
                    <div key={index} className="p-3 rounded bg-slate-950/40 border border-white/15 shadow-none">
                      <div className="flex justify-between items-start mb-2">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="h-12 w-12 rounded border border-white/15 bg-slate-950/40 overflow-hidden flex items-center justify-center shrink-0">
                            {uploadPreviewUrls.get(file) ? (
                              <img
                                src={uploadPreviewUrls.get(file)}
                                alt=""
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <FileText className="h-5 w-5 text-blue-100/70" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-white truncate">{file.name}</p>
                          <p className="text-xs text-white/60">
                            {(file.size / 1024 / 1024).toFixed(2)} MB
                          </p>
                        </div>
                        
                        {/* Status indicator */}
                        {progress && progress.status === 'completed' && (
                          <div className="flex items-center gap-1 text-white/60 ml-2">
                            <Check className="h-4 w-4" />
                            <span className="text-xs">Complete</span>
                          </div>
                        )}
                        {progress && progress.status === 'uploading' && (
                          <span className="text-xs text-white/70 ml-2">
                            {progress.progress >= 100
                              ? (file.type === 'application/pdf' ? "Processing pages..." : "Finishing upload...")
                              : "Uploading..."}
                          </span>
                        )}
                        {progress && progress.status === 'pending' && (
                          <span className="text-xs text-white/40 ml-2">Waiting...</span>
                        )}
                        {progress && progress.status === 'failed' && (
                          <div className="flex items-center gap-1 ml-2">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => retryUpload(fileId!)}
                              className="h-6 px-2 text-xs text-red-400 hover:text-red-300 border-red-400/50"
                            >
                              <AlertCircle className="h-3 w-3 mr-1" />
                              Retry
                            </Button>
                          </div>
                        )}
                        {isUploading && progress && (progress.status === 'uploading' || progress.status === 'pending') && fileId && progress.progress < 100 && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => cancelFileUpload(fileId)}
                            className="h-6 px-2 text-xs text-red-400 hover:text-red-300 !bg-transparent hover:!bg-transparent border-red-400/50 ml-2"
                            aria-label={"Cancel upload for " + file.name}
                          >
                            <X className="h-3 w-3 mr-1" />
                            Cancel
                          </Button>
                        )}
                        {!isUploading && (!progress || progress.status === 'failed') && (
                          <Button 
                            variant="ghost" 
                            size="sm" 
                            onClick={() => removeUploadingFile(index)}
                            className="text-red-500 hover:text-red-700 h-6 px-2"
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                      
                      </div>
                                            {/* Progress bar */}
                      {progress && progress.status !== 'failed' && (
                        <div className="space-y-1">
                          <div className="w-full bg-white/20 rounded-full h-2 overflow-hidden">
                            <div
                              className={`h-full bg-white/70 transition-all duration-300 ease-out ${file.type === 'application/pdf' && progress.status === 'uploading' && progress.progress >= 100 ? "animate-pulse" : ""}`}
                              style={{ width: `${progress.progress}%` }}
                            />
                          </div>
                          <p className="text-xs text-white/50">
                            {file.type === 'application/pdf' && progress.status === 'uploading' && progress.progress >= 100
                              ? "Upload complete · Processing PDF pages"
                              : `${Math.round(progress.progress)}%`}
                          </p>
                        </div>
                      )}
                      
                      {/* Error message */}
                      {progress && progress.status === 'failed' && (
                        <div className="mt-2 p-2 rounded bg-red-500/20 border border-red-500/30">
                          <p className="text-xs text-red-200 flex items-start gap-1">
                            <AlertCircle className="h-3 w-3 mt-0.5 flex-shrink-0" />
                            <span>{progress.error || 'Upload failed'}</span>
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            
            <div className="flex shrink-0 justify-end space-x-2">
              <Button className="bg-transparent border border-white/15 text-white/80 hover:bg-white/5" variant="outline" onClick={handleUploadCancel}>
                Close
              </Button>
              <Button 
                onClick={handleUploadSubmit}
                disabled={uploadingFiles.length === 0 || isUploading || !allSelectedFilesUploaded}
                data-testid="button-upload-files"
              >
                {isUploading ? (
                  uploadProgress.isProcessingPDF ? "Processing PDF..." : "Uploading..."
                ) : allSelectedFilesUploaded ? (
                  "Add Uploaded Files"
                ) : hasFailedUploads ? (
                  "Retry Failed Uploads Above"
                ) : (
                  "Upload Files"
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Table of Contents Dialog */}
      <Dialog open={showTOCDialog} onOpenChange={setShowTOCDialog}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-md border border-white/10 bg-[#0b1d3a] p-5 text-white shadow-xl sm:p-6">
          <DialogHeader className="space-y-1 text-left">
            <DialogTitle className="text-lg font-semibold text-white">Add contents item</DialogTitle>
            <p className="text-sm text-white/50">Add a section and the page where it begins.</p>
          </DialogHeader>

          <div className="space-y-4 pt-1">
            <div className="space-y-1.5">
              <Label htmlFor="toc-title" className="text-xs font-medium text-white/70">Section title</Label>
              <Input
                id="toc-title"
                autoFocus
                value={newTOCItem.title}
                onChange={(e) => setNewTOCItem(prev => ({ ...prev, title: e.target.value }))}
                placeholder="e.g. Principal's message"
                maxLength={120}
                className="h-10 border-white/15 bg-slate-950/50 text-sm text-white placeholder:text-white/30 focus-visible:border-blue-500 focus-visible:ring-blue-500/20"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="toc-page" className="text-xs font-medium text-white/70">Content page number</Label>
              <Input
                id="toc-page"
                type="number"
                inputMode="numeric"
                min="1"
                max={Math.max(contentPageItems.length, 1)}
                value={newTOCItem.pageNumber ?? ""}
                onChange={(e) => {
                  const value = e.target.value;
                  setNewTOCItem(prev => ({
                    ...prev,
                    pageNumber: value === "" ? null : Math.max(1, parseInt(value, 10) || 1),
                  }));
                }}
                placeholder="Enter page number"
                className="h-10 border-white/15 bg-slate-950/50 text-sm text-white placeholder:text-white/30 focus-visible:border-blue-500 focus-visible:ring-blue-500/20"
              />
              <p className="text-xs leading-relaxed text-white/40">
                Use the number of a content page. Covers are not included.
                {contentPageItems.length > 0 ? ` There are currently ${contentPageItems.length} content pages.` : " Upload content pages first."}
              </p>
              {newTOCItem.pageNumber !== null && newTOCItem.pageNumber > contentPageItems.length && contentPageItems.length > 0 && (
                <p className="text-xs text-amber-300">Choose a page from 1 to {contentPageItems.length}.</p>
              )}
            </div>

            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                className="border-white/15 bg-transparent text-white/75 hover:bg-white/10 hover:text-white"
                onClick={() => setShowTOCDialog(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                className="bg-blue-600 text-white hover:bg-blue-700"
                onClick={handleAddTOC}
                disabled={!newTOCItem.title.trim() || !newTOCItem.pageNumber || newTOCItem.pageNumber < 1 || (contentPageItems.length > 0 && newTOCItem.pageNumber > contentPageItems.length) || addTOCMutation.isPending}
              >
                {addTOCMutation.isPending ? "Adding..." : "Add item"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Page Preview Dialog */}
      <Dialog open={showPreviewDialog} onOpenChange={(open) => {
        setShowPreviewDialog(open);
        if (!open) {
          setPreviewPageId(null);
          setPreviewPendingUrl(null);
        }
      }}>
        <DialogContent className="max-w-2xl bg-slate-950/40 border border-white/15 shadow-none
">
          <DialogHeader>
            <DialogTitle className="text-white/80">Page Preview</DialogTitle>
          </DialogHeader>
          {previewPendingUrl ? (
            <div className="flex justify-center">
              <div className="bg-slate-950/40 border border-white/15 shadow-none
">
                <img
                  src={previewPendingUrl}
                  alt="Pending page preview"
                  className="max-w-full max-h-96 object-contain"
                />
                <div className="p-3 bg-slate-950/40 border border-white/15 shadow-none
">
                  <p className="text-sm font-medium text-blue-50">Pending Page (Unsaved)</p>
                </div>
              </div>
            </div>
          ) : previewPageId && (() => {
            const previewPage = yearbook?.pages?.find(p => p.id === previewPageId);
            return previewPage ? (
              <div className="flex justify-center">
                <div className="bg-slate-950/40 border border-white/15 shadow-none
">
                  <img
                    src={getSecureImageUrl(previewPage.imageUrl) || ''}
                    alt={previewPage.title ?? ''}
                    className="max-w-full max-h-96 object-contain"
                  />
                  <div className="p-3 bg-slate-950/40 border border-white/15 shadow-none
">
                    
                    {previewPage.pageType === "content" && (
                      <p className="text-sm font-medium text-blue-50">Page {previewPage.pageNumber}</p>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-center text-gray-500">Page not found</p>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Price Change Confirmation Dialog */}
      <Dialog open={showPriceConfirmDialog} onOpenChange={setShowPriceConfirmDialog}>
        <DialogContent className="bg-slate-900 border-white/20 text-white">
          <DialogHeader>
            <DialogTitle>Confirm Price Change</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-white/80">
              Are you sure you want to change this yearbook's price? This change cannot be modified again for the next 30 days.
            </p>
            <div className="flex items-center justify-between p-3 bg-white/10 rounded">
              <span className="text-white/80">Current Price:</span>
              <span className="font-semibold text-lg">{(pendingPrice ?? yearbook?.price) ? formatNGN(Number(pendingPrice ?? yearbook?.price)) : "Not Set"}</span>
            </div>
            <div className="flex items-center justify-between p-3 bg-slate-950/40 border border-white/15 rounded-xl shadow-none">
              <span className="text-white/80">New Price:</span>
              <span className="font-semibold text-lg">{formatNGN(Number(priceInput))}</span>
            </div>
            <div className="flex gap-3 mt-6">
              <Button
                onClick={() => {
                  if (yearbook?.id) {
                    updatePriceMutation.mutate({
                      yearbookId: yearbook.id,
                      price: parseFloat(priceInput).toFixed(2),
                    });
                  }
                  setShowPriceConfirmDialog(false);
                }}
                disabled={updatePriceMutation.isPending}
                className="flex-1"
                data-testid="button-confirm-price-change"
              >
                Confirm Change
              </Button>
              <Button
                variant="outline"
                onClick={() => setShowPriceConfirmDialog(false)}
                data-testid="button-cancel-price-change"
                className="flex-1 text-red-500 bg-white-700 backdrop-blur-lg border border-red-500 shadow-2xl cursor-pointer transition-all hover:bg-red-410 hover:scale-105 hover:text-red-600"
              >
                Cancel
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Discard Changes Confirmation Dialog */}
      <Dialog open={showDiscardDialog} onOpenChange={setShowDiscardDialog}>
        <DialogContent className="bg-slate-900 border-white/20 text-white max-w-sm">
          <DialogHeader>
            <DialogTitle>Discard Unsaved Changes?</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-white/80 text-sm">
              All unsaved changes will be permanently removed. This action cannot be undone.
            </p>
            <div className="flex gap-3">
              <Button
                onClick={() => {
                  setShowDiscardDialog(false);
                  discardChangesMutation.mutate();
                }}
                disabled={discardChangesMutation.isPending}
                className="flex-1 bg-red-500 hover:bg-red-600 border-0"
              >
                {discardChangesMutation.isPending ? "Discarding..." : "Discard Changes"}
              </Button>
              <Button
                variant="outline"
                onClick={() => setShowDiscardDialog(false)}
                className="flex-1 text-white bg-white/10 backdrop-blur-lg border border-white/20 hover:bg-white/20"
              >
                Cancel
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showDeleteAllPagesDialog} onOpenChange={setShowDeleteAllPagesDialog}>
        <DialogContent className="bg-slate-900 border-white/20 text-white">
          <DialogHeader>
            <DialogTitle>Delete All Content Pages?</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-white/80">
              Are you sure you want to delete all {yearbook?.pages?.filter(p => p.pageType === "content").length || 0} content pages? This action cannot be undone.
            </p>
            <div className="flex gap-3 mt-6">
              <Button
                onClick={() => {
                  deleteAllPagesMutation.mutate();
                }}
                disabled={deleteAllPagesMutation.isPending}
                className="flex-1 bg-red-500 hover:bg-red-600"
                data-testid="button-confirm-delete-all-pages"
              >
                {deleteAllPagesMutation.isPending ? "Deleting..." : "Delete All Pages"}
              </Button>
              <Button
                variant="outline"
                onClick={() => setShowDeleteAllPagesDialog(false)}
                data-testid="button-cancel-delete-all-pages"
                className="flex-1 text-white bg-white/10 backdrop-blur-lg border border-white/20 hover:bg-white/20"
              >
                Cancel
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete PDF Confirmation Dialog (with Password) */}
      <Dialog open={showDeletePdfDialog} onOpenChange={(open) => {
        setShowDeletePdfDialog(open);
        if (!open) {
          setDeletePassword("");
          setPdfBatchIdToDelete(null);
        }
      }}>
        <DialogContent className="bg-slate-900 border-white/20 text-white">
          <DialogHeader>
            <DialogTitle>Delete Entire PDF?</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-white/80">
              Are you sure you want to delete all pages from this PDF upload? This action cannot be undone.
            </p>
            <div className="p-3 bg-red-500/20 border border-red-500/30 rounded">
              <p className="text-sm text-red-200 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 mt-0.5 flex-shrink-0" />
                <span>⚠️ Warning: This will permanently delete the PDF and all {yearbook?.pages?.length || 0} extracted pages.</span>
              </p>
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="delete-password" className="text-white">
                Enter your password to confirm
              </Label>
              <Input
                id="delete-password"
                type="password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                placeholder="Your password"
                className="bg-white/10 border-white/30 text-white placeholder:text-white/50"
                data-testid="input-delete-password"
              />
            </div>
            
            <div className="flex gap-3 mt-6">
              <Button
                onClick={async () => {
                  if (!deletePassword) {
                    toast({
                      className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
                      title: "Password required",
                      description: "Please enter your password to confirm deletion.",
                      variant: "destructive",
                    });
                    return;
                  }
                  
                  try {
                    await verifyPasswordMutation.mutateAsync(deletePassword);
                    // Password verified, proceed with deletion
                    if (pdfBatchIdToDelete) {
                      deletePdfBatchMutation.mutate(pdfBatchIdToDelete);
                    }
                  } catch (error: any) {
                    toast({
                      className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
                      title: "Incorrect password",
                      description: "The password you entered is incorrect.",
                      variant: "destructive",
                    });
                  }
                }}
                disabled={deletePdfBatchMutation.isPending || verifyPasswordMutation.isPending || !deletePassword}
                className="flex-1 bg-red-500 hover:bg-red-600"
                data-testid="button-confirm-delete-pdf"
              >
                {deletePdfBatchMutation.isPending || verifyPasswordMutation.isPending ? "Verifying..." : "Delete PDF"}
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setShowDeletePdfDialog(false);
                  setDeletePassword("");
                  setPdfBatchIdToDelete(null);
                }}
                data-testid="button-cancel-delete-pdf"
                className="flex-1 text-white bg-white/10 backdrop-blur-lg border border-white/20 hover:bg-white/20"
              >
                Cancel
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Settings Dialog */}
      <Dialog open={showSettingsDialog} onOpenChange={(open) => {
        if (!open) {
          setShowUploadTypeConfirm(false);
          setPendingUploadType(null);
        }
        setShowSettingsDialog(open);
      }}>
        <DialogContent className="flex max-h-[calc(100dvh-1rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-[calc(100vw-1rem)] max-w-lg flex-col overflow-hidden bg-[#0b1d3a] border-white/10 text-white sm:w-[calc(100vw-2rem)]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Settings className="h-5 w-5" />
              Yearbook Settings
            </DialogTitle>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1">
            <div className="space-y-5">

            {/* Upload Type */}
            <div className="space-y-2">
              <Label className="text-white/80 text-sm font-semibold">Upload Type</Label>
              {!yearbook?.uploadType ? (
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={resetUploadTypeMutation.isPending}
                    onClick={() => resetUploadTypeMutation.mutate("pdf")}
                    className="flex flex-col items-start gap-2 rounded-lg border border-white/15 bg-white/[0.03] p-4 text-left transition-colors hover:border-blue-400/50 hover:bg-white/[0.06] disabled:opacity-50"
                  >
                    <FileText className="h-5 w-5 text-blue-300" />
                    <span className="text-sm font-semibold text-white">PDF Upload</span>
                    <span className="text-xs leading-relaxed text-white/50">Upload a complete yearbook as one PDF file.</span>
                    {resetUploadTypeMutation.isPending && pendingUploadType === "pdf" && <span className="text-xs text-blue-200">Setting up...</span>}
                  </button>
                  <button
                    type="button"
                    disabled={resetUploadTypeMutation.isPending}
                    onClick={() => resetUploadTypeMutation.mutate("image")}
                    className="flex flex-col items-start gap-2 rounded-lg border border-white/15 bg-white/[0.03] p-4 text-left transition-colors hover:border-blue-400/50 hover:bg-white/[0.06] disabled:opacity-50"
                  >
                    <Layers className="h-5 w-5 text-blue-300" />
                    <span className="text-sm font-semibold text-white">Image Upload</span>
                    <span className="text-xs leading-relaxed text-white/50">Upload and organize individual page images.</span>
                    {resetUploadTypeMutation.isPending && pendingUploadType === "image" && <span className="text-xs text-blue-200">Setting up...</span>}
                  </button>
                </div>
              ) : !showUploadTypeConfirm ? (
                <div className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-white/[0.03] p-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white">
                      {yearbook.uploadType === "pdf" ? "PDF Upload" : "Image Upload"}
                    </p>
                    <p className="mt-1 text-xs text-white/50">
                      {yearbook.uploadType === "pdf"
                        ? "Pages are sourced from an uploaded PDF file"
                        : "Pages are uploaded as individual images"}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0 border-white/20 bg-white/10 text-white hover:bg-white/20"
                    onClick={() => {
                      setPendingUploadType(yearbook.uploadType === "pdf" ? "image" : "pdf");
                      setShowUploadTypeConfirm(true);
                    }}
                  >
                    Switch to {yearbook.uploadType === "pdf" ? "Image" : "PDF"}
                  </Button>
                </div>
              ) : (
                <div className="space-y-3 rounded-lg border border-white/10 bg-white/[0.03] p-4">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-white/60" />
                    <div>
                      <p className="text-sm font-semibold text-white">This will delete all existing content</p>
                      <p className="mt-1 text-xs text-white/60">
                        {yearbook.uploadType === "pdf"
                          ? "Switching to Image upload will permanently delete the uploaded PDF and all its pages."
                          : "Switching to PDF upload will permanently delete all uploaded images and pages."}
                        {" "}This cannot be undone.
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      className="flex-1 bg-blue-600 text-white hover:bg-blue-700"
                      disabled={resetUploadTypeMutation.isPending}
                      onClick={() => {
                        if (pendingUploadType) resetUploadTypeMutation.mutate(pendingUploadType);
                      }}
                    >
                      {resetUploadTypeMutation.isPending ? "Switching..." : `Yes, switch to ${pendingUploadType === "pdf" ? "PDF" : "Image"}`}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1 border-white/20 bg-white/10 text-white hover:bg-white/20"
                      disabled={resetUploadTypeMutation.isPending}
                      onClick={() => { setShowUploadTypeConfirm(false); setPendingUploadType(null); }}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Pricing Toggle */}
            <div className="space-y-2">
              <Label className="text-white/80 text-sm font-semibold">Pricing</Label>
              <div className="flex items-center justify-between p-4 bg-white/[0.03] rounded-lg border border-white/10">
                <div className="flex-1">
                  <p className="text-sm font-medium text-white">
                    {BETA_VERSION ? "Free Access" : isFreeYearbook ? "Free Access" : "Payment Required"}
                  </p>
                  <p className="text-xs text-white/50 mt-1">
                    {BETA_VERSION ? "Payment is disabled during beta — all yearbooks are free" : isFreeYearbook ? "Anyone can view this yearbook for free" : "Users must pay to access this yearbook"}
                  </p>
                </div>
                <Switch
                  id="setting-free-yearbook"
                  checked={BETA_VERSION ? false : !isFreeYearbook}
                  onCheckedChange={(checked) => { if (!BETA_VERSION) setIsFreeYearbook(!checked); }}
                  disabled={BETA_VERSION}
                  className="data-[state=checked]:bg-white data-[state=unchecked]:bg-white/15"
                  data-testid="switch-requires-payment"
                />
              </div>
            </div>

            {/* Public preview setting */}
            <div className="space-y-2">
              <Label htmlFor="setting-free-preview-pages" className="text-white/80 text-sm font-semibold">Free preview pages</Label>
              <p className="text-xs text-white/50">Choose how many interior pages visitors can read before purchasing. All remaining pages are heavily blurred.</p>
              <select
                id="setting-free-preview-pages"
                value={String(freePreviewPages)}
                onChange={(event) => setFreePreviewPages(Number(event.target.value))}
                className="h-10 w-full rounded-md border border-white/15 bg-[#0b1d3a] px-3 text-sm text-white"
                data-testid="select-free-preview-pages"
              >
                <option value="1">1 free page</option>
                <option value="2">2 free pages</option>
              </select>
            </div>

            {/* Page Aspect Ratio Picker */}
            <div className="space-y-3">
              <div>
                <Label className="text-white/80 text-sm font-semibold">Page Aspect Ratio</Label>
                <p className="text-xs text-white/50 mt-0.5">Choose the ratio that matches your page images — like selecting a canvas size in Canva.</p>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {([
                  { label: '3:4', ratio: '3/4', w: 3, h: 4, desc: 'Portrait' },
                  { label: '9:16', ratio: '9/16', w: 9, h: 16, desc: 'Tall' },
                  { label: '1:1', ratio: '1/1', w: 1, h: 1, desc: 'Square' },
                  { label: '4:3', ratio: '4/3', w: 4, h: 3, desc: 'Landscape' },
                  { label: '16:9', ratio: '16/9', w: 16, h: 9, desc: 'Wide' },
                ] as const).map(({ label, ratio, w, h, desc }) => {
                  const isSelected = settingsAspectRatio === ratio;
                  const previewW = w >= h ? 40 : Math.round(40 * w / h);
                  const previewH = h >= w ? 40 : Math.round(40 * h / w);
                  return (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => { setSettingsAspectRatio(ratio); setCustomModeActive(false); }}
                      className={`flex flex-col items-center gap-1.5 p-2 rounded-lg border transition-all ${
                        isSelected
                          ? 'border-white/50 bg-white/10'
                          : 'border-white/20 bg-white/5 hover:bg-white/10 hover:border-white/40'
                      }`}
                    >
                      <div className="flex items-center justify-center" style={{ width: 44, height: 44 }}>
                        <div
                          className={`rounded-sm border-2 ${isSelected ? 'border-white/70 bg-white/20' : 'border-white/50 bg-white/10'}`}
                          style={{ width: previewW, height: previewH }}
                        />
                      </div>
                      <span className={`text-xs font-semibold ${isSelected ? 'text-white' : 'text-white/70'}`}>{label}</span>
                      <span className={`text-[10px] ${isSelected ? 'text-white/50' : 'text-white/40'}`}>{desc}</span>
                    </button>
                  );
                })}

                {/* Detect ratio action */}
                <button
                  type="button"
                  onClick={handleDetectRatio}
                  className="flex flex-col items-center gap-1.5 p-2 rounded-lg border transition-all border-white/20 bg-white/5 hover:bg-white/10 hover:border-white/40"
                >
                  <div className="flex items-center justify-center" style={{ width: 44, height: 44 }}>
                    <ScanLine className="h-6 w-6 text-white/50" />
                  </div>
                  <span className="text-xs font-semibold text-white/70">Detect ratio</span>
                </button>
                {/* Custom ratio button */}
                {(() => {
                  const isSelected = customModeActive || isCustomRatio(settingsAspectRatio);
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        if (!isSelected) {
                          setCustomModeActive(true);
                          setCustomWidth('');
                          setCustomHeight('');
                          setSettingsAspectRatio(null);
                        }
                      }}
                      className={`flex flex-col items-center gap-1.5 p-2 rounded-lg border transition-all ${
                        isSelected
                          ? 'border-white/50 bg-white/10'
                          : 'border-white/20 bg-white/5 hover:bg-white/10 hover:border-white/40'
                      }`}
                    >
                      <div className="flex items-center justify-center" style={{ width: 44, height: 44 }}>
                        <span className={`text-lg font-bold ${isSelected ? 'text-white' : 'text-white/40'}`}>?:?</span>
                      </div>
                      <span className={`text-xs font-semibold ${isSelected ? 'text-purple-300' : 'text-white/70'}`}>Custom</span>
                      <span className={`text-[10px] ${isSelected ? 'text-white/50' : 'text-white/40'}`}>Any size</span>
                    </button>
                  );
                })()}
              </div>

              {/* Custom resolution inputs — shown when Custom is active */}
              {(customModeActive || isCustomRatio(settingsAspectRatio)) && (
                <div className="bg-white/[0.03] rounded-lg p-3 space-y-2 border border-white/10">
                  <p className="text-xs text-white/60">Enter your image resolution and the ratio is calculated automatically.</p>
                  <div className="flex items-center gap-2">
                    <div className="flex-1">
                      <label className="text-[10px] text-white/50 uppercase tracking-wide">Width (px)</label>
                      <input
                        type="number"
                        min="1"
                        placeholder="e.g. 1080"
                        value={customWidth}
                        onChange={(e) => {
                          const w = e.target.value;
                          setCustomWidth(w);
                          const h = customHeight;
                          if (w && h && parseInt(w) > 0 && parseInt(h) > 0) {
                            setSettingsAspectRatio(`${parseInt(w)}/${parseInt(h)}`);
                          }
                        }}
                        className="w-full mt-0.5 bg-white/10 border border-white/20 rounded px-2 py-1.5 text-sm text-white placeholder-white/30 focus:outline-none focus:border-white/50"
                      />
                    </div>
                    <div className="text-white/40 mt-5 text-lg font-light">×</div>
                    <div className="flex-1">
                      <label className="text-[10px] text-white/50 uppercase tracking-wide">Height (px)</label>
                      <input
                        type="number"
                        min="1"
                        placeholder="e.g. 1920"
                        value={customHeight}
                        onChange={(e) => {
                          const h = e.target.value;
                          setCustomHeight(h);
                          const w = customWidth;
                          if (w && h && parseInt(w) > 0 && parseInt(h) > 0) {
                            setSettingsAspectRatio(`${parseInt(w)}/${parseInt(h)}`);
                          }
                        }}
                        className="w-full mt-0.5 bg-white/10 border border-white/20 rounded px-2 py-1.5 text-sm text-white placeholder-white/30 focus:outline-none focus:border-purple-400"
                      />
                    </div>
                  </div>
                  {settingsAspectRatio && isCustomRatio(settingsAspectRatio) && (
                    <p className="text-xs text-white/80">
                      Calculated ratio: <span className="font-semibold">{settingsAspectRatio}</span>
                      {customWidth && customHeight && (
                        <span className="text-white/40 ml-2">
                          ({parseInt(customWidth) > parseInt(customHeight) ? 'Landscape' : parseInt(customWidth) < parseInt(customHeight) ? 'Portrait' : 'Square'})
                        </span>
                      )}
                    </p>
                  )}
                </div>
              )}

              {settingsAspectRatio && (
                <div className="flex items-center justify-between text-xs text-white/50 bg-white/5 rounded px-3 py-1.5">
                  <span>Current ratio: <span className="text-white font-medium">{settingsAspectRatio}</span></span>
                  <button
                    type="button"
                    onClick={() => { setSettingsAspectRatio(null); setCustomWidth(''); setCustomHeight(''); setCustomModeActive(false); }}
                    className="text-white/40 hover:text-white/70 transition-colors"
                  >
                    Clear
                  </button>
                </div>
              )}
            </div>

            </div>
          </div>

          <div className="shrink-0 border-t border-white/10 pt-3 pb-[env(safe-area-inset-bottom)]">
            <div className="flex gap-3">
              <Button
                onClick={async () => {
                  if (!yearbook?.id || isSavingSettings) return;

                  const ratioChanged = settingsAspectRatio !== (yearbook.detectedAspectRatio || null);
                  const freeChanged = yearbook.isFree !== isFreeYearbook;
                  const previewPagesChanged = Number(yearbook.freePreviewPages ?? 2) !== freePreviewPages;
                  setIsSavingSettings(true);

                  try {
                    if (ratioChanged) {
                      await apiRequest("PATCH", `/api/yearbooks/${yearbook.id}`, {
                        detectedAspectRatio: settingsAspectRatio,
                      });
                    }

                    if (freeChanged) {
                      await updateFreeStatusMutation.mutateAsync({
                        yearbookId: yearbook.id,
                        isFree: isFreeYearbook,
                      });
                    }
                    if (previewPagesChanged) {
                      await apiRequest("PATCH", `/api/yearbooks/${yearbook.id}/preview-settings`, { freePreviewPages });
                    }

                    if (ratioChanged || freeChanged || previewPagesChanged) {
                      await queryClient.invalidateQueries({ queryKey: yearbookQueryKey });
                    }

                    setShowSettingsDialog(false);
                  } catch (error: any) {
                    // The free-status mutation already reports its own error.
                    if (ratioChanged && !freeChanged) {
                      toast({
                        className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
                        title: "Failed to save page aspect ratio",
                        description: error?.message || "Please try again.",
                        variant: "destructive",
                      });
                    }
                  } finally {
                    setIsSavingSettings(false);
                  }
                }}
                className="flex-1"
                disabled={isSavingSettings || updateFreeStatusMutation.isPending}
                data-testid="button-save-settings"
              >
                {isSavingSettings || updateFreeStatusMutation.isPending ? "Saving..." : "Save Settings"}
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setIsFreeYearbook(yearbook?.isFree || false);
                  setFreePreviewPages(Math.max(1, Math.min(2, Number(yearbook?.freePreviewPages ?? 2))));
                  const r = yearbook?.detectedAspectRatio || null;
                  setSettingsAspectRatio(r);
                  if (r && isCustomRatio(r)) {
                    const parts = r.split('/');
                    if (parts.length === 2) { setCustomWidth(parts[0]); setCustomHeight(parts[1]); }
                    setCustomModeActive(true);
                  } else {
                    setCustomWidth(''); setCustomHeight(''); setCustomModeActive(false);
                  }
                  setShowSettingsDialog(false);
                }}
                data-testid="button-cancel-settings"
                className="flex-1 text-white bg-white/10 backdrop-blur-lg border border-white/20 hover:bg-white/20"
              >
                Cancel
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showPublishConfirmDialog} onOpenChange={(open) => {
        if (publishMutation.isPending) return;
        if (open) setHasConfirmedPublishLimits(false);
        setShowPublishConfirmDialog(open);
      }}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-md gap-0 border border-white/10 bg-[#0b1d3a] p-0 text-white shadow-xl">
          <div className="border-b border-white/10 px-5 py-4 sm:px-6">
            <DialogHeader>
              <DialogTitle className="text-left text-base font-semibold text-white">
                Confirm Yearbook publication
              </DialogTitle>
            </DialogHeader>
            <p className="mt-2 text-sm leading-6 text-white/60">
              Publishing makes this Yearbook available to users at the price and settings you have selected. You can continue managing it after publication.
            </p>
          </div>

          <div className="space-y-4 px-5 py-5 sm:px-6">
            <section className="space-y-2">
              <h3 className="text-sm font-medium text-white">What you can change later</h3>
              <p className="text-sm leading-6 text-white/60">
                You can rearrange the existing pages, fully edit the table of contents, change the price, and update other available Yearbook settings and details.
              </p>
            </section>

            <div className="h-px bg-white/10" />

            <section className="space-y-2">
              <h3 className="text-sm font-medium text-white">What cannot be changed</h3>
              <p className="text-sm leading-6 text-white/60">
                You cannot add new pages or remove existing pages after publishing. The pages included in the Yearbook are fixed, although you can still change their order.
              </p>
            </section>

            <label className="flex cursor-pointer items-start gap-3 border-t border-white/10 pt-4">
              <input
                type="checkbox"
                checked={hasConfirmedPublishLimits}
                onChange={(event) => setHasConfirmedPublishLimits(event.target.checked)}
                disabled={publishMutation.isPending}
                className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-white"
              />
              <span className="text-sm leading-6 text-white/75">
                I understand that I can rearrange pages and change pricing after publication, but I cannot add or remove pages.
              </span>
            </label>
          </div>

          <div className="flex flex-col-reverse gap-2 border-t border-white/10 px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
            <Button
              variant="outline"
              className="border-white/15 bg-transparent text-white/75 hover:bg-white/5 hover:text-white"
              disabled={publishMutation.isPending}
              onClick={() => setShowPublishConfirmDialog(false)}
            >
              Go back and review
            </Button>
            <Button
              className="bg-blue-600 text-white hover:bg-blue-700"
              disabled={publishMutation.isPending || !hasConfirmedPublishLimits}
              onClick={() => {
                setShowPublishConfirmDialog(false);
                publishMutation.mutate();
              }}
            >
              {publishMutation.isPending ? "Publishing..." : "Confirm & Publish"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={showPublisherAgreementDialog} onOpenChange={setShowPublisherAgreementDialog}>
        <DialogContent className="max-w-2xl bg-[#0b1d3a] border border-white/15 text-white">
          <DialogHeader>
            <DialogTitle className="text-white">Publisher Agreement</DialogTitle>
          </DialogHeader>
          {publisherAgreement && (
            <div className="space-y-4">
              <p className="text-xs text-white/50">Version {publisherAgreement.version}</p>
              <div className="max-h-[55vh] overflow-y-auto rounded-lg border border-white/10 bg-slate-950/40 p-4 text-sm leading-6 text-white/80 whitespace-pre-wrap">
                {publisherAgreement.terms}
              </div>
              <p className="text-xs text-white/50">Acceptance is recorded against this organization and the current agreement version.</p>
              <div className="flex justify-end gap-2">
                <Button variant="outline" className="border-white/20 bg-white/5 text-white hover:bg-white/10" onClick={() => setShowPublisherAgreementDialog(false)} disabled={isAcceptingPublisherAgreement}>Cancel</Button>
                <Button className="bg-blue-600 text-white hover:bg-blue-700" disabled={isAcceptingPublisherAgreement} onClick={async () => {
                  if (!schoolId || !publisherAgreement?.id) return;
                  setIsAcceptingPublisherAgreement(true);
                  try {
                    await apiRequest("POST", `/api/schools/${schoolId}/publisher-agreement/accept`, { agreementVersionId: publisherAgreement.id });
                    setShowPublisherAgreementDialog(false);
                    toast({ className: "bg-blue-600/60 border border-white/20 text-white", title: "Publisher Agreement accepted" });
                    publishMutation.mutate();
                  } catch (error: any) {
                    toast({ className: "bg-red-600/60 border border-white/20 text-white", title: "Could not record acceptance", description: error?.message || "Please try again.", variant: "destructive" });
                  } finally {
                    setIsAcceptingPublisherAgreement(false);
                  }
                }}>
                  {isAcceptingPublisherAgreement ? "Recording..." : "I agree and continue"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}