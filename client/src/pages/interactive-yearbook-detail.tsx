import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useLocation } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Plus, Trash2, Save, ChevronLeft, ChevronRight, ChevronUp, ChevronDown, LayoutTemplate, Image, Users, Type, BookOpen, Eye, Pencil, Loader2, UserRound, Camera, ExternalLink, X, HardDrive, Library, Search, CheckCircle2 } from "lucide-react";

type PageTemplate = "cover" | "profiles-grid" | "photo-story" | "text-feature";
type SlidePage = {
  id: string;
  templateKey: PageTemplate;
  title: string;
  pageOrder: number;
  content: Record<string, any>;
};
type YearbukData = {
  yearbook: { id: string; title: string; description: string | null; status: string; visibility: string };
  canManage: boolean;
};
type StudentAccount = { id: string; username: string; fullName: string; profileImage?: string | null; };
type ProfileEntry = { id: string; kind: "photo" | "account"; name: string; imageUrl: string; userId?: string; username?: string; x?: number; y?: number; width?: number; height?: number; cropShape?: "circle" | "square" | "star" | "diamond"; cropZoom?: number; cropX?: number; cropY?: number; };
type CanvasElement = { id: string; type: "text" | "image" | "shape" | "profiles"; x: number; y: number; width: number; height: number; text?: string; imageUrl?: string; imageSource?: "upload" | "memory"; memoryId?: string; fill?: string; color?: string; fontSize?: number; rotation?: number; bold?: boolean; italic?: boolean; align?: "left" | "center" | "right"; opacity?: number; };
type MemoryGalleryItem = { id: string; title: string; description?: string | null; imageUrl: string; mediaType?: string; status?: string; eventDate?: string; year?: number; category?: string | null; };
const TEMPLATES: Array<{ key: PageTemplate; name: string; description: string; icon: typeof BookOpen; style: string }> = [
  { key: "cover", name: "Cover page", description: "A bold opening page for a Yearbuk or section.", icon: BookOpen, style: "from-blue-700 to-indigo-950" },
  { key: "profiles-grid", name: "Profiles grid", description: "Arrange student profiles in a clean grid.", icon: Users, style: "from-violet-700 to-fuchsia-950" },
  { key: "photo-story", name: "Photo story", description: "A large image with a caption and supporting text.", icon: Image, style: "from-emerald-700 to-teal-950" },
  { key: "text-feature", name: "Text feature", description: "A designed page for messages, stories and highlights.", icon: Type, style: "from-amber-700 to-orange-950" },
];
const defaultContent = (key: PageTemplate) => ({
  heading: key === "cover" ? "Our Story" : key === "profiles-grid" ? "Meet the Class" : key === "photo-story" ? "Moments to Remember" : "A Message to Remember",
  subtitle: key === "cover" ? "A year worth remembering" : "",
  body: "",
  imageUrl: "",
  imageCaption: "",
  columns: 3,
  profiles: "",
  profileEntries: [],
  elements: [],
});
const emptyPageTitle = (key: PageTemplate) => TEMPLATES.find((item) => item.key === key)?.name || "New page";

export default function InteractiveYearbookDetailPage() {
  const { yearbookId } = useParams<{ yearbookId: string }>();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);
  const [showTemplates, setShowTemplates] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [activeSlot, setActiveSlot] = useState<number | null>(null);
  const [showImageSourceDialog, setShowImageSourceDialog] = useState(false);
  const [imageSourceMode, setImageSourceMode] = useState<"choose" | "memory">("choose");
  const [memorySearch, setMemorySearch] = useState("");
  const [pendingImageElementId, setPendingImageElementId] = useState<string | null>(null);
  const [currentUserId] = useState(() => { try { return JSON.parse(localStorage.getItem("user") || "{}").id || ""; } catch { return ""; } });
  const [photoName, setPhotoName] = useState("");
  const [photoDraft, setPhotoDraft] = useState("");
  const [studentCropShape, setStudentCropShape] = useState<"circle" | "square" | "star" | "diamond">("square");
  const [studentCropZoom, setStudentCropZoom] = useState(1);
  const [studentCropX, setStudentCropX] = useState(50);
  const [studentCropY, setStudentCropY] = useState(50);
  const [profileDialogEntry, setProfileDialogEntry] = useState<ProfileEntry | null>(null);
  const [studentSearch, setStudentSearch] = useState("");
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [autoSaveStatus, setAutoSaveStatus] = useState<"saved" | "saving" | "error">("saved");
  const profileWasDraggedRef = useRef(false);
  const autoSaveSnapshotRef = useRef<{ pageId: string; snapshot: string } | null>(null);

  const uploadPageImage = async (file: File | Blob, fileName = "yearbuk-page-image.jpg") => {
    const userData = localStorage.getItem("user");
    const storedUser = userData ? JSON.parse(userData) : null;
    const headers: Record<string, string> = {};
    if (storedUser?.id) {
      headers.Authorization = `Bearer ${storedUser.id}`;
      if (storedUser.authVersion !== undefined) headers["X-Auth-Version"] = String(storedUser.authVersion);
    }
    const formData = new FormData();
    formData.append("pageImage", file, fileName);
    const response = await fetch(`/api/interactive-yearbooks/${yearbookId}/page-assets`, {
      method: "POST",
      headers,
      body: formData,
      credentials: "include",
    });
    if (!response.ok) {
      let message = "Could not upload image";
      try { message = (await response.json()).message || message; } catch {}
      throw new Error(message);
    }
    const result = await response.json();
    if (!result.imageUrl) throw new Error("Image upload did not return a URL");
    return result.imageUrl as string;
  };

  const dataUrlToBlob = async (dataUrl: string) => (await fetch(dataUrl)).blob();

  const normalizeLegacyPageImages = async (value: any): Promise<any> => {
    if (typeof value === "string" && value.startsWith("data:image/")) {
      const blob = await dataUrlToBlob(value);
      return uploadPageImage(blob, "migrated-page-image");
    }
    if (Array.isArray(value)) {
      const normalized = [];
      for (const item of value) normalized.push(await normalizeLegacyPageImages(item));
      return normalized;
    }
    if (value && typeof value === "object") {
      const normalized: Record<string, any> = {};
      for (const [key, nested] of Object.entries(value)) {
        normalized[key] = await normalizeLegacyPageImages(nested);
      }
      return normalized;
    }
    return value;
  };

  const { data, isLoading, isError } = useQuery<YearbukData>({
    queryKey: ["/api/interactive-yearbooks", yearbookId],
    enabled: !!yearbookId,
  });
  const { data: pageData, isLoading: pagesLoading } = useQuery<{ pages: SlidePage[] }>({
    queryKey: ["/api/interactive-yearbooks", yearbookId, "pages"],
    enabled: !!yearbookId && !!data?.canManage,
    queryFn: async () => {
      const response = await apiRequest("GET", `/api/interactive-yearbooks/${yearbookId}/pages`);
      return response.json();
    },
  });

  const { data: memoryGallery = [], isLoading: memoriesLoading } = useQuery<MemoryGalleryItem[]>({
    queryKey: ["/api/yearbuk-image-picker-memories", currentUserId],
    enabled: !!currentUserId && showImageSourceDialog && imageSourceMode === "memory",
    queryFn: async () => {
      const [ownResponse, taggedResponse] = await Promise.all([
        fetch("/api/memories/user/" + encodeURIComponent(currentUserId)),
        fetch("/api/memories/tagged/" + encodeURIComponent(currentUserId)),
      ]);
      const own = ownResponse.ok ? await ownResponse.json() : [];
      const tagged = taggedResponse.ok ? await taggedResponse.json() : [];
      const unique = new Map<string, MemoryGalleryItem>();
      [...(Array.isArray(own) ? own : []), ...(Array.isArray(tagged) ? tagged : [])].forEach((memory: MemoryGalleryItem) => {
        if (memory?.id && memory.status === "approved" && memory.mediaType !== "video" && memory.imageUrl) unique.set(memory.id, memory);
      });
      return [...unique.values()].sort((a, b) => new Date(b.eventDate || "").getTime() - new Date(a.eventDate || "").getTime());
    },
  });

  const { data: affiliationContext } = useQuery<{ organizationId: string }>({
    queryKey: ["/api/me/school-affiliation-context"],
    enabled: !!data?.canManage,
    queryFn: async () => { const response = await apiRequest("GET", "/api/me/school-affiliation-context"); return response.json(); },
    retry: false,
  });
  const { data: affiliationData } = useQuery<{ affiliations: Array<{ affiliation: any; user: StudentAccount }> }>({
    queryKey: ["/api/organizations", affiliationContext?.organizationId, "affiliations"],
    enabled: !!affiliationContext?.organizationId && !!data?.canManage,
    queryFn: async () => { const response = await apiRequest("GET", "/api/organizations/" + affiliationContext!.organizationId + "/affiliations"); return response.json(); },
  });
  const studentAccounts = (affiliationData?.affiliations || []).filter((item) => item.affiliation?.relationshipType === "student" && item.affiliation?.status === "active").map((item) => item.user);
  const { data: profileStats } = useQuery<{ posts: number; tagged: number }>({
    queryKey: ["/api/yearbuk-profile-stats", profileDialogEntry?.userId],
    enabled: profileDialogEntry?.kind === "account" && !!profileDialogEntry.userId,
    queryFn: async () => {
      const [a, b] = await Promise.all([fetch("/api/memories/user/" + profileDialogEntry!.userId), fetch("/api/memories/tagged/" + profileDialogEntry!.userId)]);
      const posts = a.ok ? await a.json() : []; const tagged = b.ok ? await b.json() : [];
      return { posts: posts.filter((item: any) => item.status === "approved").length, tagged: tagged.length };
    },
  });

  const pages = useMemo(() => [...(pageData?.pages || [])].sort((a, b) => a.pageOrder - b.pageOrder), [pageData?.pages]);
  const selectedPage = pages.find((page) => page.id === selectedPageId) || pages[0] || null;
  const selectedIndex = selectedPage ? pages.findIndex((page) => page.id === selectedPage.id) : -1;

  const createPage = useMutation({
    mutationFn: async (templateKey: PageTemplate) => {
      const response = await apiRequest("POST", `/api/interactive-yearbooks/${yearbookId}/pages`, {
        templateKey, title: emptyPageTitle(templateKey), content: defaultContent(templateKey),
      });
      return response.json();
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["/api/interactive-yearbooks", yearbookId, "pages"] });
      setSelectedPageId(result.page.id);
      setShowTemplates(false);
      setPreviewMode(false);
      toast({ title: "Page added", description: "Your new slide is ready to edit." });
    },
    onError: (error: any) => toast({ title: "Could not add page", description: error.message, variant: "destructive" }),
  });
  const savePage = useMutation({
    mutationFn: async (page: SlidePage) => {
      const content = await normalizeLegacyPageImages(page.content);
      const response = await apiRequest("PATCH", `/api/interactive-yearbooks/${yearbookId}/pages/${page.id}`, {
        title: page.title, content,
      });
      return response.json();
    },
    onSuccess: (result) => {
      autoSaveSnapshotRef.current = {
        pageId: result.page.id,
        snapshot: JSON.stringify({ title: result.page.title, content: result.page.content }),
      };
      setAutoSaveStatus("saved");
      queryClient.setQueryData(["/api/interactive-yearbooks", yearbookId, "pages"], (old: any) => ({
        pages: (old?.pages || []).map((page: SlidePage) => page.id === result.page.id ? result.page : page),
      }));
      toast({ title: "Page saved" });
    },
    onError: (error: any) => {
      setAutoSaveStatus("error");
      toast({ title: "Could not save page", description: error.message, variant: "destructive" });
    },
  });
  const deletePage = useMutation({
    mutationFn: async (pageId: string) => {
      const response = await apiRequest("DELETE", `/api/interactive-yearbooks/${yearbookId}/pages/${pageId}`);
      return response.json();
    },
    onSuccess: () => {
      setSelectedPageId(null);
      queryClient.invalidateQueries({ queryKey: ["/api/interactive-yearbooks", yearbookId, "pages"] });
      toast({ title: "Page deleted" });
    },
    onError: (error: any) => toast({ title: "Could not delete page", description: error.message, variant: "destructive" }),
  });

  const updateSelected = (patch: Partial<SlidePage>) => {
    if (!selectedPage) return;
    queryClient.setQueryData(["/api/interactive-yearbooks", yearbookId, "pages"], (old: any) => ({
      pages: (old?.pages || []).map((page: SlidePage) => page.id === selectedPage.id ? { ...page, ...patch } : page),
    }));
  };
  const updateContent = (patch: Record<string, any>) => {
    if (selectedPage) updateSelected({ content: { ...selectedPage.content, ...patch } });
  };
  useEffect(() => {
    if (!selectedPage || !data?.canManage || previewMode) return;
    const snapshot = JSON.stringify({ title: selectedPage.title, content: selectedPage.content });
    const previous = autoSaveSnapshotRef.current;
    if (!previous || previous.pageId !== selectedPage.id) {
      autoSaveSnapshotRef.current = { pageId: selectedPage.id, snapshot };
      return;
    }
    if (previous.snapshot === snapshot) return;
    const pageId = selectedPage.id;
    const title = selectedPage.title;
    const content = selectedPage.content;
    const timer = window.setTimeout(async () => {
      setAutoSaveStatus("saving");
      try {
        const normalizedContent = await normalizeLegacyPageImages(content);
        const response = await apiRequest("PATCH", `/api/interactive-yearbooks/${yearbookId}/pages/${pageId}`, { title, content: normalizedContent });
        const result = await response.json();
        const savedPage = result.page as SlidePage | undefined;
        const savedSnapshot = savedPage
          ? JSON.stringify({ title: savedPage.title, content: savedPage.content })
          : snapshot;
        autoSaveSnapshotRef.current = { pageId, snapshot: savedSnapshot };
        if (savedPage) {
          queryClient.setQueryData(["/api/interactive-yearbooks", yearbookId, "pages"], (old: any) => ({
            pages: (old?.pages || []).map((page: SlidePage) => page.id === savedPage.id ? savedPage : page),
          }));
        }
        setAutoSaveStatus("saved");
      } catch {
        setAutoSaveStatus("error");
        toast({ title: "Auto-save failed", description: "Your changes are still on this page. Use Save page to retry.", variant: "destructive" });
      }
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [selectedPage?.id, selectedPage?.title, selectedPage?.content, data?.canManage, previewMode, yearbookId, toast]);

  const movePage = async (direction: -1 | 1) => {
    if (selectedIndex < 0) return;
    const target = pages[selectedIndex + direction];
    if (!target) return;
    const current = pages[selectedIndex];
    await Promise.all([
      apiRequest("PATCH", `/api/interactive-yearbooks/${yearbookId}/pages/${current.id}`, { pageOrder: target.pageOrder }),
      apiRequest("PATCH", `/api/interactive-yearbooks/${yearbookId}/pages/${target.id}`, { pageOrder: current.pageOrder }),
    ]);
    await queryClient.invalidateQueries({ queryKey: ["/api/interactive-yearbooks", yearbookId, "pages"] });
    setSelectedPageId(current.id);
  };

  if (isLoading || pagesLoading) return <main className="min-h-screen bg-slate-950 p-8 text-center text-white">Loading Yearbuk Studio…</main>;
  if (isError || !data?.yearbook) return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-950 p-6 text-center text-white">
      <h1 className="text-xl font-semibold">Yearbuk unavailable</h1>
      <p className="mt-2 text-sm text-slate-300">This Yearbuk may be unavailable to your account.</p>
      <Button className="bg-blue-600 text-white hover:bg-blue-500 mt-5" onClick={() => setLocation("/interactive-yearbooks")}><ArrowLeft className="mr-2 h-4 w-4" />Back to Yearbuks</Button>
    </main>
  );
  if (!data.canManage) return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-950 p-6 text-center text-white">
      <h1 className="text-xl font-semibold">Yearbuk viewer coming next</h1>
      <p className="mt-2 text-sm text-slate-300">The slide editor is currently available to the organization managing this Yearbuk.</p>
      <Button className="bg-blue-600 text-white hover:bg-blue-500 mt-5" onClick={() => setLocation("/interactive-yearbooks")}>Back to Yearbuks</Button>
    </main>
  );

  const content = selectedPage?.content || {};
  const template = TEMPLATES.find((item) => item.key === selectedPage?.templateKey) || TEMPLATES[0];
  const profileEntries: ProfileEntry[] = Array.isArray(content.profileEntries) ? content.profileEntries : [];
  const elements: CanvasElement[] = Array.isArray(content.elements) ? content.elements : [];
  const selectedElement = elements.find((element) => element.id === selectedElementId) || null;
  const convertPresetToElements = () => {
    if (!selectedPage || elements.length) return;
    const next: CanvasElement[] = [{ id: crypto.randomUUID(), type: "text", x: 8, y: 7, width: 84, height: 17, text: content.heading || selectedPage.title, color: selectedPage.templateKey === "cover" ? "#ffffff" : "#172554", fontSize: selectedPage.templateKey === "cover" ? 38 : 30 }];
    if (content.subtitle) next.push({ id: crypto.randomUUID(), type: "text", x: 8, y: 24, width: 84, height: 10, text: content.subtitle, color: selectedPage.templateKey === "cover" ? "#dbeafe" : "#475569", fontSize: 18 });
    if (selectedPage.templateKey === "profiles-grid") next.push({ id: crypto.randomUUID(), type: "profiles", x: 8, y: 36, width: 84, height: 55 });
    if (selectedPage.templateKey === "photo-story") {
      if (content.imageUrl) next.push({ id: crypto.randomUUID(), type: "image", x: 8, y: 36, width: 84, height: 40, imageUrl: content.imageUrl });
      if (content.imageCaption) next.push({ id: crypto.randomUUID(), type: "text", x: 8, y: 78, width: 84, height: 10, text: content.imageCaption, color: "#475569", fontSize: 14 });
    }
    if (selectedPage.templateKey === "text-feature" && content.body) next.push({ id: crypto.randomUUID(), type: "text", x: 8, y: 36, width: 84, height: 48, text: content.body, color: "#334155", fontSize: 16 });
    updateContent({ elements: next }); setSelectedElementId(next[0].id);
  };
  const buildPresetElements = (): CanvasElement[] => {
    if (!selectedPage) return [];
    const next: CanvasElement[] = [{
      id: crypto.randomUUID(), type: "text", x: 8, y: 7, width: 84, height: 17,
      text: content.heading || selectedPage.title,
      color: selectedPage.templateKey === "cover" ? "#ffffff" : "#172554",
      fontSize: selectedPage.templateKey === "cover" ? 38 : 30,
    }];
    if (content.subtitle) next.push({
      id: crypto.randomUUID(), type: "text", x: 8, y: 24, width: 84, height: 10,
      text: content.subtitle, color: selectedPage.templateKey === "cover" ? "#dbeafe" : "#475569", fontSize: 18,
    });
    if (selectedPage.templateKey === "profiles-grid") next.push({ id: crypto.randomUUID(), type: "profiles", x: 8, y: 36, width: 84, height: 55 });
    if (selectedPage.templateKey === "photo-story") {
      if (content.imageUrl) next.push({ id: crypto.randomUUID(), type: "image", x: 8, y: 36, width: 84, height: 40, imageUrl: content.imageUrl });
      if (content.imageCaption) next.push({ id: crypto.randomUUID(), type: "text", x: 8, y: 78, width: 84, height: 10, text: content.imageCaption, color: "#475569", fontSize: 14 });
    }
    if (selectedPage.templateKey === "text-feature" && content.body) next.push({ id: crypto.randomUUID(), type: "text", x: 8, y: 36, width: 84, height: 48, text: content.body, color: "#334155", fontSize: 16 });
    return next;
  };
  const addElement = (type: CanvasElement["type"]) => {
    if (!selectedPage) return;
    // The first inserted object converts the preset into editable elements.
    // Keep the preset's title/content instead of replacing it with a blank canvas.
    const baseElements = elements.length ? elements : buildPresetElements();
    const element: CanvasElement = type === "text"
      ? { id: crypto.randomUUID(), type, x: 8, y: 12, width: 54, height: 12, text: "Double-click to edit text", color: "#172554", fontSize: 22 }
      : type === "image"
        ? { id: crypto.randomUUID(), type, x: 8, y: selectedPage.templateKey === "cover" ? 38 : 36, width: 48, height: 25, imageUrl: "", fill: "#e2e8f0" }
        : { id: crypto.randomUUID(), type, x: 12, y: 20, width: 34, height: 12, fill: "#2563eb" };
    updateContent({ elements: [...baseElements, element] });
    setSelectedElementId(element.id);
    if (type === "image") { setPendingImageElementId(element.id); setImageSourceMode("choose"); setMemorySearch(""); setShowImageSourceDialog(true); }
  };
  const updateElement = (patch: Partial<CanvasElement>) => {
    if (!selectedElement) return;
    updateContent({ elements: elements.map((element) => element.id === selectedElement.id ? { ...element, ...patch } : element) });
  };
  const reorderElement = (direction: -1 | 1) => {
    if (!selectedElement) return;
    const index = elements.findIndex((element) => element.id === selectedElement.id), target = index + direction;
    if (target < 0 || target >= elements.length) return;
    const next = [...elements]; [next[index], next[target]] = [next[target], next[index]];
    updateContent({ elements: next });
  };
  const resizeElement = (element: CanvasElement, event: any) => {
    event.preventDefault(); event.stopPropagation();
    setSelectedElementId(element.id);
    const node = event.currentTarget.parentElement, parent = node?.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect(), startX = event.clientX, startY = event.clientY;
    const startWidth = element.width, startHeight = element.height;
    const onMove = (moveEvent: PointerEvent) => {
      const width = Math.max(5, Math.min(100 - element.x, startWidth + ((moveEvent.clientX - startX) / rect.width) * 100));
      const height = Math.max(5, Math.min(100 - element.y, startHeight + ((moveEvent.clientY - startY) / rect.height) * 100));
      queryClient.setQueryData(["/api/interactive-yearbooks", yearbookId, "pages"], (old: any) => ({
        pages: (old?.pages || []).map((page: SlidePage) => page.id === selectedPage.id ? { ...page, content: { ...page.content, elements: (page.content.elements || []).map((item: CanvasElement) => item.id === element.id ? { ...item, width, height } : item) } } : page),
      }));
    };
    const onUp = () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); };
    window.addEventListener("pointermove", onMove); window.addEventListener("pointerup", onUp, { once: true });
  };
  const removeElement = () => {
    if (!selectedElement) return;
    updateContent({ elements: elements.filter((element) => element.id !== selectedElement.id) });
    setSelectedElementId(null);
  };
  const moveElement = (element: CanvasElement, event: any) => {
    if (previewMode) return;
    event.preventDefault(); event.stopPropagation();
    setSelectedElementId(element.id);
    const node = event.currentTarget, parent = node.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect(), startX = event.clientX, startY = event.clientY;
    const originX = element.x, originY = element.y;
    node.setPointerCapture(event.pointerId);
    const onMove = (moveEvent: PointerEvent) => {
      const nextX = Math.max(0, Math.min(100 - element.width, originX + ((moveEvent.clientX - startX) / rect.width) * 100));
      const nextY = Math.max(0, Math.min(100 - element.height, originY + ((moveEvent.clientY - startY) / rect.height) * 100));
      queryClient.setQueryData(["/api/interactive-yearbooks", yearbookId, "pages"], (old: any) => ({
        pages: (old?.pages || []).map((page: SlidePage) => page.id === selectedPage.id ? { ...page, content: { ...page.content, elements: (page.content.elements || []).map((item: CanvasElement) => item.id === element.id ? { ...item, x: nextX, y: nextY } : item) } } : page),
      }));
    };
    const onUp = () => { node.removeEventListener("pointermove", onMove); node.removeEventListener("pointerup", onUp); };
    node.addEventListener("pointermove", onMove); node.addEventListener("pointerup", onUp, { once: true });
  };
  const profileClipPath = (shape?: ProfileEntry["cropShape"]) => shape === "circle" ? "circle(50% at 50% 50%)" : shape === "star" ? "polygon(50% 0%, 61% 35%, 98% 35%, 68% 57%, 79% 91%, 50% 70%, 21% 91%, 32% 57%, 2% 35%, 39% 35%)" : shape === "diamond" ? "polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)" : "inset(0)";
  const profileImageStyle = (entry: ProfileEntry) => ({ clipPath: profileClipPath(entry.cropShape), transform: `scale(${entry.cropZoom || 1})`, objectPosition: `${entry.cropX ?? 50}% ${entry.cropY ?? 50}%` });
  const profilePosition = (entry: ProfileEntry, index: number) => ({
    x: entry.x ?? (index % 4) * 25 + 1,
    y: entry.y ?? Math.floor(index / 4) * 34 + 1,
    width: entry.width ?? 23,
    height: entry.height ?? 31,
  });
  const moveProfileEntry = (entry: ProfileEntry, index: number, event: any) => {
    if (previewMode) return;
    profileWasDraggedRef.current = false;
    event.preventDefault(); event.stopPropagation();
    const node = event.currentTarget, parent = node.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const startX = event.clientX, startY = event.clientY;
    const origin = profilePosition(entry, index);
    node.setPointerCapture(event.pointerId);
    const onMove = (moveEvent: PointerEvent) => {
      if (Math.abs(moveEvent.clientX - startX) > 3 || Math.abs(moveEvent.clientY - startY) > 3) profileWasDraggedRef.current = true;
      const x = Math.max(0, Math.min(100 - origin.width, origin.x + ((moveEvent.clientX - startX) / rect.width) * 100));
      const y = Math.max(0, Math.min(100 - origin.height, origin.y + ((moveEvent.clientY - startY) / rect.height) * 100));
      queryClient.setQueryData(["/api/interactive-yearbooks", yearbookId, "pages"], (old: any) => ({
        pages: (old?.pages || []).map((page: SlidePage) => page.id === selectedPage.id
          ? { ...page, content: { ...page.content, profileEntries: (page.content.profileEntries || []).map((item: ProfileEntry) => item.id === entry.id ? { ...item, x, y } : item) } }
          : page),
      }));
    };
    const onUp = () => { node.removeEventListener("pointermove", onMove); node.removeEventListener("pointerup", onUp); };
    node.addEventListener("pointermove", onMove); node.addEventListener("pointerup", onUp, { once: true });
  };
  const resizeProfileEntry = (entry: ProfileEntry, event: any) => {
    event.preventDefault(); event.stopPropagation();
    const node = event.currentTarget.parentElement, parent = node?.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    const startX = event.clientX, startY = event.clientY;
    const origin = profilePosition(entry, profileEntries.findIndex((item) => item.id === entry.id));
    const onMove = (moveEvent: PointerEvent) => {
      const width = Math.max(10, Math.min(100 - origin.x, origin.width + ((moveEvent.clientX - startX) / rect.width) * 100));
      const height = Math.max(12, Math.min(100 - origin.y, origin.height + ((moveEvent.clientY - startY) / rect.height) * 100));
      queryClient.setQueryData(["/api/interactive-yearbooks", yearbookId, "pages"], (old: any) => ({
        pages: (old?.pages || []).map((page: SlidePage) => page.id === selectedPage.id
          ? { ...page, content: { ...page.content, profileEntries: (page.content.profileEntries || []).map((item: ProfileEntry) => item.id === entry.id ? { ...item, width, height } : item) } }
          : page),
      }));
    };
    const onUp = () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); };
    window.addEventListener("pointermove", onMove); window.addEventListener("pointerup", onUp, { once: true });
  };

  return (
    <main className="min-h-screen bg-[#071326] text-white">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#08172b]/95 px-4 py-3 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Button className="text-slate-200 hover:bg-white/10 hover:text-white" size="sm" variant="ghost" onClick={() => setLocation("/interactive-yearbooks")}><ArrowLeft className="mr-1 h-4 w-4" />Back</Button>
            <div className="min-w-0"><p className="text-xs uppercase tracking-wider text-blue-300">Yearbuk Studio</p><h1 className="truncate text-lg font-semibold">{data.yearbook.title}</h1></div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button className="bg-blue-600 text-white hover:bg-blue-500" size="sm" variant={previewMode ? "default" : "outline"} onClick={() => setPreviewMode(!previewMode)}><Eye className="mr-2 h-4 w-4" />{previewMode ? "Edit page" : "Preview"}</Button>
            <Button className="bg-blue-600 text-white hover:bg-blue-500" size="sm" onClick={() => setShowTemplates(true)}><Plus className="mr-2 h-4 w-4" />New page</Button>
            {selectedPage && !previewMode && <><span className="hidden text-xs text-slate-400 sm:inline">{autoSaveStatus === "saving" ? "Auto-saving…" : autoSaveStatus === "error" ? "Auto-save needs attention" : "All changes saved"}</span><Button className="bg-blue-600 text-white hover:bg-blue-500" size="sm" onClick={() => savePage.mutate(selectedPage)} disabled={savePage.isPending}><Save className="mr-2 h-4 w-4" />{savePage.isPending ? "Saving…" : "Save page"}</Button></>}
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-[1500px] gap-4 p-3 sm:p-5 lg:grid-cols-[250px_minmax(0,1fr)_300px]">
        <aside className="space-y-3">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Slides <span className="text-xs text-slate-400">({pages.length})</span></h2><Button className="border-white/20 bg-slate-800 text-slate-100 hover:bg-slate-700 hover:text-white" size="sm" variant="outline" onClick={() => setShowTemplates(true)}><Plus className="h-4 w-4" /></Button></div>
          {pages.length === 0 ? <div className="rounded-xl border border-dashed border-white/20 p-4 text-sm text-slate-400">Your Yearbuk is empty. Add your first designed page to begin.</div> : pages.map((page, index) => {
            const item = TEMPLATES.find((entry) => entry.key === page.templateKey) || TEMPLATES[0];
            return <button key={page.id} onClick={() => { setSelectedPageId(page.id); setPreviewMode(false); }} className={`w-full rounded-xl border p-3 text-left transition ${selectedPage?.id === page.id ? "border-blue-400 bg-blue-500/15" : "border-white/10 bg-white/[0.04] hover:bg-white/[0.08]"}`}>
              <div className={`mb-2 flex h-20 items-center justify-center rounded-lg bg-gradient-to-br ${item.style}`}><item.icon className="h-7 w-7 text-white/90" /></div>
              <p className="text-xs text-slate-400">Slide {index + 1} · {item.name}</p><p className="truncate text-sm font-medium">{page.title}</p>
            </button>;
          })}
        </aside>

        <section className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{previewMode ? "Slide preview" : "Page canvas"}</h2>
            {selectedPage && <div className="flex items-center gap-1">
              <Button className="border-white/20 bg-slate-800 text-slate-100 hover:bg-slate-700 hover:text-white" size="icon" variant="outline" disabled={selectedIndex <= 0} onClick={() => movePage(-1)} aria-label="Move page up"><ChevronUp className="h-4 w-4" /></Button>
              <Button className="border-white/20 bg-slate-800 text-slate-100 hover:bg-slate-700 hover:text-white" size="icon" variant="outline" disabled={selectedIndex >= pages.length - 1} onClick={() => movePage(1)} aria-label="Move page down"><ChevronDown className="h-4 w-4" /></Button>
              <Button className="border border-red-400/30 bg-red-600 text-white hover:bg-red-500" size="icon" variant="destructive" onClick={() => { if (window.confirm("Delete this page permanently?")) deletePage.mutate(selectedPage.id); }} disabled={deletePage.isPending} aria-label="Delete page"><Trash2 className="h-4 w-4" /></Button>
            </div>}
          </div>
          {selectedPage && !previewMode && <div className="flex flex-wrap gap-2 rounded-xl border border-white/10 bg-white/[0.04] p-3">
            <span className="mr-1 self-center text-xs font-semibold uppercase tracking-wide text-slate-400">Insert</span>
            <Button className="border-white/20 bg-slate-800 text-slate-100 hover:bg-slate-700 hover:text-white" size="sm" variant="outline" onClick={() => addElement("text")}><Type className="mr-1 h-4 w-4" />Text</Button>
            <Button className="border-white/20 bg-slate-800 text-slate-100 hover:bg-slate-700 hover:text-white" size="sm" variant="outline" onClick={() => addElement("image")}><Image className="mr-1 h-4 w-4" />Image</Button>
            <Button className="border-white/20 bg-slate-800 text-slate-100 hover:bg-slate-700 hover:text-white" size="sm" variant="outline" onClick={() => addElement("shape")}><Plus className="mr-1 h-4 w-4" />Shape</Button>
            <Button className="border-white/20 bg-slate-800 text-slate-100 hover:bg-slate-700 hover:text-white" size="sm" variant="outline" onClick={convertPresetToElements} disabled={elements.length > 0}>Convert preset</Button>
            <Button className="border-white/20 bg-slate-800 text-slate-100 hover:bg-slate-700 hover:text-white" size="sm" variant="outline" onClick={() => addElement("profiles")}>Student profiles</Button>
            <span className="self-center text-xs text-slate-400">Select and drag independent elements on the page.</span>
          </div>}
          {!selectedPage ? <div className="flex min-h-[420px] flex-col items-center justify-center rounded-2xl border border-dashed border-white/20 bg-white/[0.03] p-8 text-center"><LayoutTemplate className="mb-4 h-12 w-12 text-blue-300" /><h3 className="text-xl font-semibold">Start building your Yearbuk</h3><p className="mt-2 max-w-md text-sm text-slate-400">Choose one of the four page designs. You can reuse designs and arrange pages in any order.</p><Button className="bg-blue-600 text-white hover:bg-blue-500 mt-5" onClick={() => setShowTemplates(true)}><Plus className="mr-2 h-4 w-4" />Choose a page design</Button></div> :
            <div className="mx-auto w-full max-w-[620px] overflow-hidden rounded-2xl border border-white/15 bg-[#f7f8fc] text-slate-900 shadow-2xl">
              <div className={`relative flex aspect-[3/4] flex-col overflow-hidden p-4 sm:p-8 ${selectedPage.templateKey === "cover" ? "justify-center bg-gradient-to-br from-[#102c59] via-[#214d85] to-[#101d3a] text-white" : selectedPage.templateKey === "profiles-grid" ? "bg-slate-50" : selectedPage.templateKey === "photo-story" ? "bg-[#eaf3ef]" : "bg-[#fff8ed]"}`}>
                {elements.length === 0 && selectedPage.templateKey === "cover" && <div className="absolute -right-12 -top-16 h-64 w-64 rounded-full border-[30px] border-white/10" /> }
                {elements.length === 0 && <>
                <p className={`relative text-xs font-bold uppercase tracking-[0.25em] ${selectedPage.templateKey === "cover" ? "text-blue-200" : "text-blue-700"}`}>{data.yearbook.title}</p>
                <h2 className="relative mt-4 max-w-3xl break-words text-3xl font-black leading-tight sm:text-5xl">{content.heading || selectedPage.title}</h2>
                {content.subtitle && <p className={`relative mt-3 max-w-2xl text-base sm:text-xl ${selectedPage.templateKey === "cover" ? "text-blue-100" : "text-slate-600"}`}>{content.subtitle}</p>}
                </>}
                {elements.length === 0 && selectedPage.templateKey === "profiles-grid" && <div className="relative mt-6 min-h-[260px] rounded-xl border border-dashed border-slate-300/70 bg-white/50 p-2"><div className="absolute inset-0">{profileEntries.map((entry, i) => { const pos = profilePosition(entry, i); return <button type="button" key={entry.id} onPointerDown={(event) => moveProfileEntry(entry, i, event)} onClick={(event) => { event.stopPropagation(); if (profileWasDraggedRef.current) { profileWasDraggedRef.current = false; return; } setProfileDialogEntry(entry); }} className="absolute overflow-hidden rounded-lg border border-slate-200 bg-white p-1 text-center shadow-sm touch-none" style={{ left: pos.x + "%", top: pos.y + "%", width: pos.width + "%", height: pos.height + "%" }}><div className="h-[72%] w-full overflow-hidden"><img src={entry.imageUrl} alt={entry.name} className="h-full w-full rounded object-cover" style={profileImageStyle(entry)} /></div><span className="block truncate pt-1 text-[10px] font-semibold">{entry.name}</span>{!previewMode && <span onPointerDown={(event) => resizeProfileEntry(entry, event)} className="absolute bottom-0 right-0 h-3 w-3 cursor-nwse-resize rounded-tl bg-blue-600 ring-1 ring-white" />}</button>; })}</div>{!previewMode && <button type="button" onClick={() => { setSelectedStudentIds([]); setActiveSlot(profileEntries.length); }} className="absolute bottom-2 right-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white shadow">+ Add students</button>}{profileEntries.length === 0 && <p className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-sm text-slate-500">Add students, then drag each profile anywhere on the page.</p>}</div>}
                {elements.length === 0 && selectedPage.templateKey === "photo-story" && <div className="relative mt-5 flex min-h-32 flex-1 items-center justify-center overflow-hidden rounded-xl bg-slate-200">{content.imageUrl ? <img src={content.imageUrl} alt={content.imageCaption || content.heading} className="max-h-64 w-full object-cover" /> : <div className="text-center text-slate-500"><Image className="mx-auto mb-2 h-10 w-10" /><span className="text-sm">Your featured image will appear here</span></div>}</div>}
                {elements.length === 0 && selectedPage.templateKey === "text-feature" && <div className="relative mt-6 max-w-3xl whitespace-pre-wrap text-sm leading-7 text-slate-700 sm:text-base">{content.body || "Your story, message or special feature will appear here."}</div>}
                {elements.length === 0 && selectedPage.templateKey === "photo-story" && content.imageCaption && <p className="relative mt-3 text-sm italic text-slate-600">{content.imageCaption}</p>}
                {elements.length === 0 && selectedPage.templateKey === "cover" && <p className="relative mt-8 text-xs uppercase tracking-widest text-blue-200">A collection of memories</p>}
                {elements.map((element) => <div key={element.id} onPointerDown={(event) => moveElement(element, event)} onClick={(event) => { event.stopPropagation(); setSelectedElementId(element.id); }} className={`absolute touch-none cursor-move overflow-hidden rounded-md ${selectedElementId === element.id && !previewMode ? "z-20 ring-2 ring-blue-500 ring-offset-2 ring-offset-white" : "z-10"}`} style={{ left: element.x + "%", top: element.y + "%", width: element.width + "%", height: element.height + "%", transform: `rotate(${element.rotation || 0}deg)`, background: element.type === "shape" ? element.fill : "transparent" }}>
                  {element.type === "text" && <div className="h-full w-full whitespace-pre-wrap break-words p-2 font-semibold" style={{ color: element.color || "#172554", fontSize: element.fontSize || 22, fontWeight: element.bold === false ? 400 : 700, fontStyle: element.italic ? "italic" : "normal", textAlign: element.align || "left", opacity: element.opacity ?? 1 }}>{element.text}</div>}
                  {element.type === "image" && (element.imageUrl ? <img src={element.imageUrl} alt="Page element" className="h-full w-full object-cover" draggable={false} /> : <div className="flex h-full items-center justify-center bg-slate-200 text-xs text-slate-600"><Image className="mr-2 h-4 w-4" />Choose an image</div>)}
                  {element.type === "shape" && <div className="h-full w-full border border-black/10" />}
                  {element.type === "profiles" && <div className="relative h-full w-full overflow-hidden">{profileEntries.map((entry, i) => { const pos = profilePosition(entry, i); return <button type="button" key={entry.id} onPointerDown={(event) => moveProfileEntry(entry, i, event)} onClick={(event) => { event.stopPropagation(); if (profileWasDraggedRef.current) { profileWasDraggedRef.current = false; return; } setProfileDialogEntry(entry); }} className="absolute overflow-hidden rounded-md border border-slate-200 bg-white p-1 text-center text-slate-800 shadow-sm touch-none" style={{ left: pos.x + "%", top: pos.y + "%", width: pos.width + "%", height: pos.height + "%" }}><div className="h-[72%] w-full overflow-hidden"><img src={entry.imageUrl} alt={entry.name} className="h-full w-full rounded object-cover" style={profileImageStyle(entry)} /></div><span className="block truncate pt-1 text-[9px] font-semibold">{entry.name}</span>{!previewMode && <span onPointerDown={(event) => resizeProfileEntry(entry, event)} className="absolute bottom-0 right-0 h-3 w-3 cursor-nwse-resize rounded-tl bg-blue-600 ring-1 ring-white" />}</button>; })}{!previewMode && <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); setSelectedStudentIds([]); setActiveSlot(profileEntries.length); }} className="absolute bottom-1 right-1 z-30 rounded bg-blue-600 px-2 py-1 text-[9px] font-semibold text-white">+ Add students</button>}</div>}
                  {!previewMode && selectedElementId === element.id && <button type="button" aria-label="Resize element" onPointerDown={(event) => resizeElement(element, event)} className="absolute bottom-0 right-0 h-4 w-4 cursor-nwse-resize rounded-tl bg-blue-600 ring-2 ring-white" />}
                </div>)}
              </div>
            </div>
          }
          {selectedPage && <div className="flex items-center justify-between text-xs text-slate-400"><span>Slide {selectedIndex + 1} of {pages.length}</span><div className="flex gap-2"><Button className="border-white/20 bg-slate-800 text-slate-100 hover:bg-slate-700 hover:text-white" size="sm" variant="outline" disabled={selectedIndex <= 0} onClick={() => setSelectedPageId(pages[selectedIndex - 1].id)}><ChevronLeft className="h-4 w-4" />Previous</Button><Button className="border-white/20 bg-slate-800 text-slate-100 hover:bg-slate-700 hover:text-white" size="sm" variant="outline" disabled={selectedIndex >= pages.length - 1} onClick={() => setSelectedPageId(pages[selectedIndex + 1].id)}>Next<ChevronRight className="h-4 w-4" /></Button></div></div>}
        </section>

        <aside className="space-y-4">
          {selectedElement && !previewMode && <div className="rounded-xl border border-blue-400/40 bg-blue-500/[0.08] p-4">
            <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Selected element</h2><div className="flex gap-1"><Button className="border-white/20 bg-slate-800 text-slate-100 hover:bg-slate-700 hover:text-white" size="sm" variant="outline" disabled={elements.findIndex((item) => item.id === selectedElement.id) === 0} onClick={() => reorderElement(-1)}>Back</Button><Button className="border-white/20 bg-slate-800 text-slate-100 hover:bg-slate-700 hover:text-white" size="sm" variant="outline" disabled={elements.findIndex((item) => item.id === selectedElement.id) === elements.length - 1} onClick={() => reorderElement(1)}>Front</Button><Button className="border border-red-400/30 bg-red-600 text-white hover:bg-red-500" size="sm" variant="destructive" onClick={removeElement}><Trash2 className="mr-1 h-3 w-3" />Delete</Button></div></div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-slate-300">Width (%)<input type="number" min="5" max="100" value={Math.round(selectedElement.width)} onChange={(e) => updateElement({ width: Math.max(5, Math.min(100, Number(e.target.value))) })} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-2 py-2 text-white" /></label>
              <label className="text-xs text-slate-300">Height (%)<input type="number" min="5" max="100" value={Math.round(selectedElement.height)} onChange={(e) => updateElement({ height: Math.max(5, Math.min(100, Number(e.target.value))) })} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-2 py-2 text-white" /></label>
              <label className="text-xs text-slate-300">Horizontal position (%)<input type="number" min="0" max="100" value={Math.round(selectedElement.x)} onChange={(e) => updateElement({ x: Math.max(0, Math.min(100, Number(e.target.value))) })} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-2 py-2 text-white" /></label>
              <label className="text-xs text-slate-300">Vertical position (%)<input type="number" min="0" max="100" value={Math.round(selectedElement.y)} onChange={(e) => updateElement({ y: Math.max(0, Math.min(100, Number(e.target.value))) })} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-2 py-2 text-white" /></label>
              <label className="text-xs text-slate-300">Rotation (°)<input type="number" min="-180" max="180" value={selectedElement.rotation || 0} onChange={(e) => updateElement({ rotation: Math.max(-180, Math.min(180, Number(e.target.value))) })} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-2 py-2 text-white" /></label>
            </div>
            {selectedElement.type === "text" && <>
              <label className="mt-3 block text-xs text-slate-300">Text<textarea rows={3} value={selectedElement.text || ""} onChange={(e) => updateElement({ text: e.target.value })} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-white" /></label>
              <div className="mt-2 grid grid-cols-2 gap-2"><label className="text-xs text-slate-300">Font size<input type="number" min="8" max="96" value={selectedElement.fontSize || 22} onChange={(e) => updateElement({ fontSize: Math.max(8, Math.min(96, Number(e.target.value))) })} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-2 py-2 text-white" /></label><label className="text-xs text-slate-300">Text colour<input type="color" value={selectedElement.color || "#172554"} onChange={(e) => updateElement({ color: e.target.value })} className="mt-1 h-9 w-full rounded-lg bg-slate-900" /></label></div>
              <div className="mt-2 grid grid-cols-2 gap-2"><label className="text-xs text-slate-300">Alignment<select value={selectedElement.align || "left"} onChange={(e) => updateElement({ align: e.target.value as "left" | "center" | "right" })} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-2 py-2 text-white"><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></label><div className="flex items-end gap-3 pb-2 text-xs text-slate-300"><label className="flex items-center gap-1"><input type="checkbox" checked={selectedElement.bold !== false} onChange={(e) => updateElement({ bold: e.target.checked })} />Bold</label><label className="flex items-center gap-1"><input type="checkbox" checked={!!selectedElement.italic} onChange={(e) => updateElement({ italic: e.target.checked })} />Italic</label></div></div>
            </>}
            {selectedElement.type === "image" && <div className="mt-3 space-y-2"><p className="text-xs text-slate-300">Image source: <span className="font-semibold text-blue-200">{selectedElement.imageSource === "memory" ? "Yearbuk Memory" : selectedElement.imageUrl ? "Internal Storage" : "Not selected"}</span></p><Button className="w-full border-white/20 bg-slate-800 text-slate-100 hover:bg-slate-700 hover:text-white" size="sm" variant="outline" onClick={() => { setPendingImageElementId(selectedElement.id); setImageSourceMode("choose"); setMemorySearch(""); setShowImageSourceDialog(true); }}><Image className="mr-2 h-4 w-4" />Choose or change image</Button></div>}
            {selectedElement.type === "shape" && <label className="mt-3 block text-xs text-slate-300">Fill colour<input type="color" value={selectedElement.fill || "#2563eb"} onChange={(e) => updateElement({ fill: e.target.value })} className="mt-1 h-9 w-full rounded-lg bg-slate-900" /></label>}
            <p className="mt-3 text-xs text-slate-400">Drag to reposition; use the blue corner handle to resize. Use Front and Back to change stacking order.</p>
            <div className="mt-4 border-t border-white/10 pt-3"><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Page layers</p><div className="space-y-1">{elements.map((element, index) => <button key={element.id} onClick={() => setSelectedElementId(element.id)} className={`flex w-full items-center justify-between rounded-md px-2 py-2 text-left text-xs ${selectedElement.id === element.id ? "bg-blue-500/20 text-blue-100" : "bg-white/[0.04] text-slate-300"}`}><span>{index + 1}. {element.type === "text" ? (element.text || "Text").slice(0, 24) : element.type === "image" ? "Image" : element.type === "profiles" ? "Student profiles" : "Shape"}</span><span>{element.type}</span></button>)}</div></div>
          </div>}
          <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
            <div className="mb-3 flex items-center gap-2"><Pencil className="h-4 w-4 text-blue-300" /><h2 className="font-semibold">Page content</h2></div>
            {!selectedPage ? <p className="text-sm text-slate-400">Select or create a slide to edit its content.</p> : previewMode ? <p className="text-sm text-slate-400">Switch to Edit page to change this slide.</p> : <div className="space-y-3">
              <label className="block text-xs font-medium text-slate-300">Page name<input value={selectedPage.title} onChange={(e) => updateSelected({ title: e.target.value })} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white" /></label>
              <label className="block text-xs font-medium text-slate-300">Main heading<input value={content.heading || ""} onChange={(e) => updateContent({ heading: e.target.value })} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white" /></label>
              <label className="block text-xs font-medium text-slate-300">Subtitle / supporting line<input value={content.subtitle || ""} onChange={(e) => updateContent({ subtitle: e.target.value })} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white" /></label>
              {selectedPage.templateKey === "profiles-grid" && <>
                <label className="block text-xs font-medium text-slate-300">Grid columns<select value={String(content.columns || 3)} onChange={(e) => updateContent({ columns: Number(e.target.value) })} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white"><option value="2">2 columns</option><option value="3">3 columns</option><option value="4">4 columns</option></select></label>
                <div className="rounded-lg border border-white/10 bg-slate-900/70 p-3"><p className="text-sm font-medium text-white">Student profile slots</p><p className="mt-1 text-xs leading-5 text-slate-400">Select an empty slot on the page to add a photo or link a student account. Click an existing entry to preview it.</p><p className="mt-2 text-xs text-blue-300">{profileEntries.length} of 12 slots filled</p></div>
              </>}
              {selectedPage.templateKey === "photo-story" && <>
                <label className="block text-xs font-medium text-slate-300">Image URL<input value={content.imageUrl || ""} onChange={(e) => updateContent({ imageUrl: e.target.value })} placeholder="Paste an image URL" className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white" /></label>
                <label className="block text-xs font-medium text-slate-300">Image caption<input value={content.imageCaption || ""} onChange={(e) => updateContent({ imageCaption: e.target.value })} className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white" /></label>
              </>}
              {selectedPage.templateKey === "text-feature" && <label className="block text-xs font-medium text-slate-300">Story / message<textarea rows={9} value={content.body || ""} onChange={(e) => updateContent({ body: e.target.value })} placeholder="Write the story or message for this page…" className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white" /></label>}
              <Button className="bg-blue-600 text-white hover:bg-blue-500 w-full" onClick={() => savePage.mutate(selectedPage)} disabled={savePage.isPending}><Save className="mr-2 h-4 w-4" />{savePage.isPending ? "Saving…" : "Save changes"}</Button>
            </div>}
          </div>
          <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
            <h3 className="font-semibold">About the page designs</h3>
            <p className="mt-2 text-sm leading-6 text-slate-400">These four reusable layouts are the first building blocks. Add them in any combination, edit each page independently, then arrange the slides in the order you want.</p>
          </div>
        </aside>
      </div>




      {showImageSourceDialog && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowImageSourceDialog(false); }}>
        <div className="max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-2xl border border-white/15 bg-[#0c1c32] text-white shadow-2xl">
          <div className="flex items-start justify-between border-b border-white/10 p-5"><div><h2 className="text-xl font-bold">Insert image</h2><p className="mt-1 text-sm text-slate-400">Choose where you want to get this image.</p></div><Button className="text-slate-200 hover:bg-white/10 hover:text-white" size="icon" variant="ghost" onClick={() => setShowImageSourceDialog(false)}><X className="h-4 w-4" /></Button></div>
          {imageSourceMode === "choose" ? <div className="grid gap-3 p-5 sm:grid-cols-2">
            <label className="cursor-pointer rounded-xl border border-white/10 bg-white/[0.04] p-5 transition hover:border-blue-400 hover:bg-white/[0.08]"><HardDrive className="mb-4 h-8 w-8 text-blue-300" /><h3 className="font-semibold">Internal Storage</h3><p className="mt-1 text-sm leading-5 text-slate-400">Upload an image from your device.</p><input type="file" accept="image/*" className="sr-only" onChange={async (event) => { const file = event.target.files?.[0]; if (!file || !pendingImageElementId) return; if (!file.type.startsWith("image/")) { toast({ title: "Choose an image file", variant: "destructive" }); return; } if (file.size > 12 * 1024 * 1024) { toast({ title: "Image is too large", description: "Please choose an image smaller than 12 MB.", variant: "destructive" }); return; } try { const imageUrl = await uploadPageImage(file, file.name); updateContent({ elements: elements.map((item) => item.id === pendingImageElementId ? { ...item, imageUrl, imageSource: "upload", memoryId: undefined } : item) }); setSelectedElementId(pendingImageElementId); setShowImageSourceDialog(false); setPendingImageElementId(null); toast({ title: "Image uploaded" }); } catch (error: any) { toast({ title: "Image upload failed", description: error.message, variant: "destructive" }); } finally { event.target.value = ""; } }} /></label>
            <button type="button" onClick={() => { setImageSourceMode("memory"); setMemorySearch(""); }} className="rounded-xl border border-white/10 bg-white/[0.04] p-5 text-left transition hover:border-violet-400 hover:bg-white/[0.08]"><Library className="mb-4 h-8 w-8 text-violet-300" /><h3 className="font-semibold">Use a Memory</h3><p className="mt-1 text-sm leading-5 text-slate-400">Choose an image from your selected Yearbuk memories.</p></button>
          </div> : <div className="p-5">
            <div className="mb-4 flex items-center justify-between gap-3"><div><h3 className="font-semibold">Your Memory Gallery</h3><p className="text-xs text-slate-400">Only approved image memories are available to insert.</p></div><Button className="border-white/20 bg-slate-800 text-slate-100 hover:bg-slate-700 hover:text-white" size="sm" variant="outline" onClick={() => setImageSourceMode("choose")}>Back</Button></div>
            <div className="relative mb-4"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={memorySearch} onChange={(event) => setMemorySearch(event.target.value)} placeholder="Search your memories…" className="w-full rounded-lg border border-white/15 bg-slate-900 py-2 pl-9 pr-3 text-sm text-white" /></div>
            <div className="max-h-[55vh] overflow-y-auto">
              {memoriesLoading ? <div className="py-12 text-center text-sm text-slate-400"><Loader2 className="mx-auto mb-2 h-6 w-6 animate-spin" />Loading your memories…</div> : memoryGallery.filter((memory) => (memory.title || "").toLowerCase().includes(memorySearch.toLowerCase()) || (memory.description || "").toLowerCase().includes(memorySearch.toLowerCase()) || String(memory.year || "").includes(memorySearch)).length === 0 ? <div className="py-12 text-center"><Library className="mx-auto mb-3 h-8 w-8 text-slate-500" /><p className="font-medium">No matching memories</p><p className="mt-1 text-sm text-slate-400">Approved image memories from your gallery will appear here.</p></div> : <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {memoryGallery.filter((memory) => (memory.title || "").toLowerCase().includes(memorySearch.toLowerCase()) || (memory.description || "").toLowerCase().includes(memorySearch.toLowerCase()) || String(memory.year || "").includes(memorySearch)).map((memory) => <button key={memory.id} type="button" onClick={() => { if (!pendingImageElementId) return; updateContent({ elements: elements.map((item) => item.id === pendingImageElementId ? { ...item, imageUrl: memory.imageUrl, imageSource: "memory", memoryId: memory.id } : item) }); setSelectedElementId(pendingImageElementId); setShowImageSourceDialog(false); setPendingImageElementId(null); }} className="group overflow-hidden rounded-xl border border-white/10 bg-white/[0.04] text-left transition hover:border-blue-400 hover:bg-white/[0.08]"><div className="relative aspect-[4/3] bg-slate-800"><img src={memory.imageUrl} alt={memory.title || "Memory"} loading="lazy" className="h-full w-full object-cover transition group-hover:scale-[1.02]" /><span className="absolute right-2 top-2 rounded-full bg-black/60 p-1 text-white opacity-0 transition group-hover:opacity-100"><CheckCircle2 className="h-4 w-4" /></span></div><div className="p-2"><p className="truncate text-sm font-medium">{memory.title || "Untitled memory"}</p><p className="mt-1 text-xs text-slate-400">{memory.year || (memory.eventDate ? new Date(memory.eventDate).getFullYear() : "")}</p></div></button>)}
              </div>}
            </div>
          </div>}
        </div>
      </div>}
      {activeSlot !== null && <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) { setActiveSlot(null); setPhotoDraft(""); } }}>
        <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-[#0c1c32] p-5 shadow-2xl">
          <div className="flex items-start justify-between"><div><h2 className="text-lg font-bold">Add to student slot</h2><p className="mt-1 text-sm text-slate-400">Choose how this student should appear.</p></div><Button className="text-slate-200 hover:bg-white/10 hover:text-white" size="icon" variant="ghost" onClick={() => { setActiveSlot(null); setPhotoDraft(""); }}><X className="h-4 w-4" /></Button></div><div className="mt-4 space-y-3 rounded-xl border border-white/10 bg-white/[0.04] p-3"><p className="text-xs font-semibold text-slate-200">Photo crop</p><div className="grid grid-cols-4 gap-2">{(["circle", "square", "star", "diamond"] as const).map((shape) => <button key={shape} type="button" onClick={() => setStudentCropShape(shape)} className={`rounded-lg border px-2 py-2 text-xs capitalize ${studentCropShape === shape ? "border-blue-400 bg-blue-500/20 text-white" : "border-white/10 bg-white/[0.04] text-slate-300"}`}>{shape}</button>)}</div><label className="block text-xs text-slate-300">Zoom <input type="range" min="1" max="3" step="0.05" value={studentCropZoom} onChange={(event) => setStudentCropZoom(Number(event.target.value))} className="mt-2 w-full" /></label><label className="block text-xs text-slate-300">Horizontal position <input type="range" min="0" max="100" value={studentCropX} onChange={(event) => setStudentCropX(Number(event.target.value))} className="mt-2 w-full" /></label><label className="block text-xs text-slate-300">Vertical position <input type="range" min="0" max="100" value={studentCropY} onChange={(event) => setStudentCropY(Number(event.target.value))} className="mt-2 w-full" /></label></div>
          {!photoDraft && <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <label className="cursor-pointer rounded-xl border border-white/10 bg-white/[0.04] p-4 hover:border-blue-400"><Camera className="mb-3 h-7 w-7 text-blue-300" /><p className="font-semibold">Insert photo</p><p className="mt-1 text-xs leading-5 text-slate-400">Upload, crop and name a photo. It won't be linked to an account.</p><input type="file" accept="image/*" className="sr-only" onChange={(event) => { const f = event.target.files?.[0]; if (!f) return; if (!f.type.startsWith("image/")) { toast({ title: "Choose an image file", variant: "destructive" }); return; } if (f.size > 12 * 1024 * 1024) { toast({ title: "Image is too large", description: "Please choose an image smaller than 12 MB.", variant: "destructive" }); event.target.value = ""; return; } const reader = new FileReader(); reader.onload = () => setPhotoDraft(String(reader.result || "")); reader.onerror = () => toast({ title: "Could not read this image", variant: "destructive" }); reader.readAsDataURL(f); }} /></label>
            <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4"><UserRound className="mb-3 h-7 w-7 text-violet-300" /><p className="font-semibold">Insert student account</p><p className="mt-1 text-xs leading-5 text-slate-400">Choose an active student account. Name and profile picture are linked automatically.</p></div>
          </div>}
          {photoDraft && <div className="mt-5 space-y-3"><p className="text-sm font-medium">Crop photo preview</p><div className="mx-auto aspect-square w-56 overflow-hidden bg-black/30" style={{ clipPath: profileClipPath(studentCropShape) }}><img src={photoDraft} alt="Crop preview" className="h-full w-full object-cover transition-transform" style={{ transform: `scale(${studentCropZoom})`, objectPosition: `${studentCropX}% ${studentCropY}%` }} /></div><label className="block text-xs text-slate-300">Horizontal position <input type="range" min="0" max="100" value={studentCropX} onChange={(event) => setStudentCropX(Number(event.target.value))} className="mt-2 w-full" /></label><label className="block text-xs text-slate-300">Vertical position <input type="range" min="0" max="100" value={studentCropY} onChange={(event) => setStudentCropY(Number(event.target.value))} className="mt-2 w-full" /></label><label className="block text-sm text-slate-300">Student name<input value={photoName} onChange={(event) => setPhotoName(event.target.value)} placeholder="Enter student's name" className="mt-1 w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white" /></label><div className="flex justify-end gap-2"><Button className="border-white/20 bg-slate-800 text-slate-100 hover:bg-slate-700 hover:text-white" variant="outline" onClick={() => setPhotoDraft("")}>Choose another</Button><Button className="bg-blue-600 text-white hover:bg-blue-500" disabled={!photoName.trim()} onClick={async () => { try { const imageBlob = await dataUrlToBlob(photoDraft); const imageUrl = await uploadPageImage(imageBlob, "student-photo.jpg"); const index = profileEntries.length; const next = [...profileEntries, { id: crypto.randomUUID(), kind: "photo" as const, name: photoName.trim(), imageUrl, cropShape: studentCropShape, cropZoom: studentCropZoom, cropX: studentCropX, cropY: studentCropY, x: (index % 4) * 25 + 1, y: Math.floor(index / 4) * 34 + 1, width: 23, height: 31 }]; updateContent({ profileEntries: next }); setPhotoDraft(""); setPhotoName(""); setStudentCropShape("square"); setStudentCropZoom(1); setStudentCropX(50); setStudentCropY(50); setActiveSlot(null); toast({ title: "Student photo uploaded" }); } catch (error: any) { toast({ title: "Photo upload failed", description: error.message, variant: "destructive" }); } }}>Crop & insert</Button></div></div>}
          {!photoDraft && <div className="mt-4 space-y-2"><input value={studentSearch} onChange={(event) => setStudentSearch(event.target.value)} placeholder="Search current students…" className="w-full rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-sm text-white" /><div className="max-h-56 space-y-2 overflow-y-auto">{studentAccounts.filter((s) => (s.fullName || "").toLowerCase().includes(studentSearch.toLowerCase()) || (s.username || "").toLowerCase().includes(studentSearch.toLowerCase())).map((student) => <button key={student.id} type="button" onClick={() => setSelectedStudentIds((current) => current.includes(student.id) ? current.filter((id) => id !== student.id) : [...current, student.id])} className={`flex w-full items-center gap-3 rounded-lg border p-2 text-left ${selectedStudentIds.includes(student.id) ? "border-blue-400 bg-blue-500/15" : "border-white/10 bg-white/[0.04] hover:bg-white/10"}`}><div className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-slate-700">{student.profileImage && <img src={student.profileImage} alt="" className="h-full w-full object-cover" />}</div><div className="min-w-0 flex-1"><p className="text-sm font-medium">{student.fullName}</p><p className="text-xs text-slate-400">@{student.username}</p></div><span className="text-xs text-blue-200">{selectedStudentIds.includes(student.id) ? "Selected" : "Select"}</span></button>)}{studentAccounts.length === 0 && <p className="py-4 text-center text-xs text-slate-400">No active student accounts found for this organization.</p>}</div><Button className="mt-3 w-full bg-blue-600 text-white hover:bg-blue-500" disabled={selectedStudentIds.length === 0} onClick={() => { const chosen = studentAccounts.filter((student) => selectedStudentIds.includes(student.id)); const start = profileEntries.length; const additions = chosen.map((student, offset) => { const index = start + offset; return { id: crypto.randomUUID(), kind: "account" as const, userId: student.id, username: student.username, name: student.fullName, imageUrl: student.profileImage || "", cropShape: studentCropShape, cropZoom: studentCropZoom, cropX: studentCropX, cropY: studentCropY, x: (index % 4) * 25 + 1, y: Math.floor(index / 4) * 34 + 1, width: 23, height: 31 }; }); updateContent({ profileEntries: [...profileEntries, ...additions] }); setSelectedStudentIds([]); setActiveSlot(null); }}>Add {selectedStudentIds.length || ""} selected students</Button></div>}
        </div>
      </div>}
      {profileDialogEntry && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setProfileDialogEntry(null); }}>
        <div className="relative w-full max-w-md overflow-hidden rounded-2xl border border-white/15 bg-[#0d1b30] text-white shadow-2xl"><Button className="text-slate-200 hover:bg-white/10 hover:text-white absolute right-2 top-2 z-10" size="icon" variant="ghost" onClick={() => setProfileDialogEntry(null)}><X className="h-4 w-4" /></Button>{!previewMode && <Button className="absolute left-3 top-3 z-10 border-red-400/40 bg-red-600 text-white hover:bg-red-500" size="sm" variant="destructive" onClick={() => { updateContent({ profileEntries: profileEntries.filter((entry) => entry.id !== profileDialogEntry.id) }); setProfileDialogEntry(null); toast({ title: "Student entry removed", description: "The image was removed from this page only." }); }}><Trash2 className="mr-1 h-3 w-3" />Remove from page</Button>}
          {profileDialogEntry.kind === "photo" ? <div className="p-4"><div className="flex max-h-[70vh] items-center justify-center overflow-hidden rounded-xl bg-black/30"><img src={profileDialogEntry.imageUrl} alt={profileDialogEntry.name} className="max-h-[70vh] w-full object-contain" /></div><h2 className="mt-4 text-center text-lg font-semibold">{profileDialogEntry.name}</h2></div> :
          <div className="p-6 pt-10 text-center"><div className="mx-auto h-28 w-28 overflow-hidden rounded-full border-4 border-white/10 bg-slate-800">{profileDialogEntry.imageUrl && <img src={profileDialogEntry.imageUrl} alt={profileDialogEntry.name} className="h-full w-full object-cover" />}</div><h2 className="mt-4 text-xl font-bold">{profileDialogEntry.name}</h2><p className="mt-1 text-sm text-slate-400">@{profileDialogEntry.username}</p><div className="mt-6 grid grid-cols-2 gap-3"><div className="rounded-xl bg-white/[0.06] p-4"><p className="text-2xl font-bold">{profileStats?.posts ?? "—"}</p><p className="mt-1 text-xs text-slate-400">Posts</p></div><div className="rounded-xl bg-white/[0.06] p-4"><p className="text-2xl font-bold">{profileStats?.tagged ?? "—"}</p><p className="mt-1 text-xs text-slate-400">Tagged</p></div></div><p className="mt-4 text-xs text-slate-400">Posts and tagged photos are not displayed in this preview.</p>{!previewMode && <label className="mt-4 block cursor-pointer rounded-lg border border-white/15 px-3 py-2 text-sm text-center hover:bg-white/10">Change grid photo<input type="file" accept="image/*" className="sr-only" onChange={(event) => { const f = event.target.files?.[0]; if (!f) return; const reader = new FileReader(); reader.onload = () => { const image = new window.Image(); image.onload = () => { const canvas = document.createElement("canvas"); const size = Math.min(image.width, image.height); canvas.width = 640; canvas.height = 640; const ctx = canvas.getContext("2d"); if (!ctx) return; ctx.drawImage(image, (image.width-size)/2, (image.height-size)/2, size, size, 0, 0, 640, 640); canvas.toBlob(async (blob) => { if (!blob) return; try { const imageUrl = await uploadPageImage(blob, "student-profile-photo.jpg"); const next = profileEntries.map((entry) => entry.id === profileDialogEntry.id ? { ...entry, imageUrl } : entry); updateContent({ profileEntries: next }); setProfileDialogEntry({ ...profileDialogEntry, imageUrl }); toast({ title: "Profile photo updated" }); } catch (error: any) { toast({ title: "Photo upload failed", description: error.message, variant: "destructive" }); } }, "image/jpeg", 0.82); }; image.src = String(reader.result || ""); }; reader.readAsDataURL(f); }} /></label>}<Button className="bg-blue-600 text-white hover:bg-blue-500 mt-3 w-full" onClick={() => { if (profileDialogEntry.username) setLocation("/" + profileDialogEntry.username); }}>View full profile <ExternalLink className="ml-2 h-4 w-4" /></Button></div>}
        </div>
      </div>}

      {showTemplates && <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/75 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowTemplates(false); }}>
        <div className="w-full max-w-3xl rounded-2xl border border-white/15 bg-[#0c1c32] p-5 shadow-2xl">
          <div className="mb-4 flex items-start justify-between"><div><h2 className="text-xl font-bold">Choose a page design</h2><p className="mt-1 text-sm text-slate-400">You can reuse any design as many times as you need.</p></div><Button className="text-slate-200 hover:bg-white/10 hover:text-white" size="sm" variant="ghost" onClick={() => setShowTemplates(false)}>Close</Button></div>
          <div className="grid gap-3 sm:grid-cols-2">{TEMPLATES.map((item) => <button key={item.key} disabled={createPage.isPending} onClick={() => createPage.mutate(item.key)} className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-left transition hover:border-blue-400 hover:bg-white/[0.08]">
            <div className={`mb-3 flex h-28 items-center justify-center rounded-lg bg-gradient-to-br ${item.style}`}><item.icon className="h-9 w-9 text-white" /></div><h3 className="font-semibold">{item.name}</h3><p className="mt-1 text-sm text-slate-400">{item.description}</p>
          </button>)}</div>
          {createPage.isPending && <p className="mt-4 flex items-center justify-center text-sm text-blue-200"><Loader2 className="mr-2 h-4 w-4 animate-spin" />Creating page…</p>}
        </div>
      </div>}
    </main>
  );
}
