import { useState, useEffect } from "react";
import { useLocation, useRoute } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { MapPin, Calendar, Users, BookOpen, Image as ImageIcon, Award, Plus, Settings, Search, ArrowUpDown, ShoppingCart, Eye, Mail, Phone, GraduationCap, UserCheck } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { LoginDialog } from "@/components/LoginDialog";
import JoinSchoolDialog from "@/components/JoinSchoolDialog";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useCurrency } from "@/contexts/CurrencyContext";
import { BETA_VERSION } from "@shared/constants";
import { getPublicFrontCoverUrl, getPublicMemoryUrl } from "@/lib/secure-image";
import { MemoryImageDialog } from "@/components/MemoryImageDialog";

function readSchoolProfileProgress(key?: string): Record<string, any> { if (!key) return {}; try { return JSON.parse(localStorage.getItem(key) || "{}"); } catch { return {}; } }

interface SchoolProfileData {
  school: {
    id: string;
    organizationId?: string | null;
    username: string;
    name: string;
    logo: string | null;
    coverPhoto: string | null;
    motto: string | null;
    aboutDescription: string | null;
    city: string;
    state: string | null;
    address: string | null;
    country: string;
    yearFounded: number;
    website: string | null;
  };
  yearbooks: any[];
  memories: any[];
}

interface SchoolStats {
  memoriesCount: number;
  yearbooksCount: number;
}

interface Memory {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string;
  cloudinaryPublicId: string | null;
  eventDate: string;
  year: number;
  category: string | null;
  uploadedBy?: string | null;
  canDelete?: boolean;
}

interface Yearbook {
  id: string;
  year: number;
  title: string;
  frontCoverUrl: string | null;
  backCoverUrl: string | null;
  isFree: boolean;
  price: string | null;
  orientation: string | null;
  uploadType: string | null;
}

interface InstagramSchoolProfileProps {
  schoolUsername: string;
  initialTab?: "memories" | "yearbooks" | "alumni" | "connections" | "profile";
  inDashboard?: boolean;
  onBack?: () => void;
  showBackButton?: boolean;
  onYearbookOpen?: () => void;
  persistenceKey?: string;
}

export default function InstagramSchoolProfile({ 
  schoolUsername, 
  initialTab = "memories",
  inDashboard = false,
  onBack,
  showBackButton = false,
  onYearbookOpen,
  persistenceKey
}: InstagramSchoolProfileProps) {
  const { user } = useAuth();
  const { formatPrice, convertPrice } = useCurrency();
  const [location, setLocation] = useLocation();
  const [activeTab, setActiveTab] = useState(() => readSchoolProfileProgress(persistenceKey).activeTab || (initialTab === "alumni" ? "connections" : initialTab));
  const [showLoginDialog, setShowLoginDialog] = useState(false);
  const [loginRedirectContext, setLoginRedirectContext] = useState<{ intent: string; schoolId?: string } | undefined>();
  const [selectedMemoryIndex, setSelectedMemoryIndex] = useState<number | null>(() => readSchoolProfileProgress(persistenceKey).selectedMemoryIndex ?? null);
  const [deletingMemoryId, setDeletingMemoryId] = useState<string | null>(null);
  const [isEditingPhone, setIsEditingPhone] = useState(false);
  const [editingPhoneNumber, setEditingPhoneNumber] = useState("");
  const [yearbookSearchTerm, setYearbookSearchTerm] = useState(() => readSchoolProfileProgress(persistenceKey).yearbookSearchTerm || "");
  const [yearbookSortBy, setYearbookSortBy] = useState<'year-desc' | 'year-asc' | 'price-desc' | 'price-asc'>(() => readSchoolProfileProgress(persistenceKey).yearbookSortBy || 'year-desc');
  const [showCartPopup, setShowCartPopup] = useState(() => readSchoolProfileProgress(persistenceKey).showCartPopup || false);
  const [selectedYearForCart, setSelectedYearForCart] = useState<{year: string; price: number} | null>(() => readSchoolProfileProgress(persistenceKey).selectedYearForCart || null);
  const [showJoinSchoolDialog, setShowJoinSchoolDialog] = useState(false);
  const [touchStart, setTouchStart] = useState<number | null>(null);
  const [touchEnd, setTouchEnd] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [mousePanStart, setMousePanStart] = useState<{ x: number; y: number; px: number; py: number } | null>(null);
  const [touchPanStart, setTouchPanStart] = useState<{ x: number; y: number; px: number; py: number } | null>(null);
  const [lastPinchDistance, setLastPinchDistance] = useState<number | null>(null);
  const [lastTapTime, setLastTapTime] = useState(0);
  

  useEffect(() => {
    if (!persistenceKey) return;
    try { localStorage.setItem(persistenceKey, JSON.stringify({ activeTab, selectedMemoryIndex, yearbookSearchTerm, yearbookSortBy, showCartPopup, selectedYearForCart })); } catch {}
  }, [persistenceKey, activeTab, selectedMemoryIndex, yearbookSearchTerm, yearbookSortBy, showCartPopup, selectedYearForCart]);

  const { data: profileData, isLoading: profileLoading } = useQuery<SchoolProfileData>({
    queryKey: ["/api/schools/profile-by-username", schoolUsername],
  });

  // Match the school owner check used by the standalone school profile.
  const isSchoolOwner = user?.userType === "school" && user?.schoolId === profileData?.school.id;

  // Fetch school stats
  const { data: stats } = useQuery<SchoolStats>({
    queryKey: ["/api/schools", profileData?.school.id, "stats"],
    enabled: !!profileData?.school.id,
  });

  // Read approved school connections from the canonical School Affiliation System.
  const { data: affiliationData, isLoading: affiliationsLoading } = useQuery<{ affiliations: Array<{ affiliation: { id: string; organizationId: string; relationshipType: "student" | "alumni"; admissionYear?: number | null; graduationYear?: number | null; expectedGraduationYear?: number | null; didNotGraduate?: boolean; status: string }; organization: { id: string; name: string } }> }>({
    queryKey: ["/api/me/affiliations"],
    enabled: !!user && !!profileData?.school.organizationId,
  });

  const verifiedSchoolConnections = (affiliationData?.affiliations ?? []).filter(({ affiliation }) =>
    affiliation.status === "active" && affiliation.organizationId === profileData?.school.organizationId
  );

  // Fetch all memories for memories tab
  const { data: allMemories = [], isLoading: memoriesLoading } = useQuery<Memory[]>({
    queryKey: ["/api/schools", profileData?.school.id, "memories-all", user?.id],
    enabled: !!profileData?.school.id && activeTab === "memories",
    queryFn: async () => {
      const response = await fetch(`/api/schools/${profileData!.school.id}/memories-all`, {
        headers: user?.id ? { Authorization: `Bearer ${user.id}` } : {},
      });
      if (!response.ok) throw new Error("Could not load school memories");
      return response.json();
    },
  });

  // Fetch all yearbooks for yearbooks tab
  const { data: allYearbooks = [], isLoading: yearbooksLoading } = useQuery<Yearbook[]>({
    queryKey: ["/api/schools", profileData?.school.id, "yearbooks-all"],
    enabled: !!profileData?.school.id && activeTab === "yearbooks",
  });

  const { data: publicBooks = [], isLoading: publicBooksLoading } = useQuery<Array<any>>({
    queryKey: ["/api/schools", profileData?.school.id, "books", "public"],
    enabled: !!profileData?.school.id && activeTab === "yearbooks",
    queryFn: async () => {
      const response = await fetch(`/api/schools/${profileData!.school.id}/books/public`);
      if (!response.ok) throw new Error("Could not load published Books");
      return response.json();
    },
  });

  // Fetch viewer's purchased years for this school
  const { data: viewerPurchases = [] } = useQuery({
    queryKey: ["/api/viewer-year-purchases", user?.id, profileData?.school.id],
    enabled: !!user && !!profileData?.school.id && activeTab === "yearbooks",
    queryFn: async () => {
      if (!user?.id || !profileData?.school.id) return [];
      const res = await fetch(`/api/viewer-year-purchases/${user.id}/${profileData.school.id}`);
      if (!res.ok) return [];
      return res.json();
    },
  });


  const handleTabChange = (value: string) => {
    // For school owners clicking yearbooks/alumni, the onClick handler already navigates
    // to the standalone routes, so we skip the tab change logic
    if (isSchoolOwner && (value === "yearbooks" || value === "alumni" || value === "connections")) {
      return;
    }
    
    setActiveTab(value as typeof activeTab);
    if (value !== "yearbooks") {
      setShowCartPopup(false);
      setSelectedYearForCart(null);
    }
    if (inDashboard) {
      if (value === "memories") {
        setLocation(`/${schoolUsername}`, { replace: true });
      } else {
        setLocation(`/${schoolUsername}/${value}`, { replace: true });
      }
    }
  };

  // Handle phone number update
  const handlePhoneNumberUpdate = async () => {
    if (!user) return;
    
    try {
      const response = await fetch(`/api/users/${user.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${user.id}`,
        },
        body: JSON.stringify({ phoneNumber: editingPhoneNumber }),
      });
      
      if (response.ok) {
        setIsEditingPhone(false);
        toast({
          title: "Phone number updated",
          description: "Your phone number has been successfully updated.",
        });
      }
    } catch (error) {
      toast({
        title: "Error",
        description: "Failed to update phone number. Please try again.",
        variant: "destructive",
      });
    }
  };

  const handleAddToCart = async () => {
    if (!selectedYearForCart || !user || !profileData?.school.id) return;
    
    try {
      const cartItemData = {
        userId: user.id,
        schoolId: profileData.school.id,
        year: parseInt(selectedYearForCart.year),
        price: selectedYearForCart.price.toString()
      };
      
      await apiRequest("POST", "/api/cart", cartItemData);
      
      toast({
        className: "bg-blue-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
        title: "Added to cart!",
        description: `${selectedYearForCart.year} yearbook has been added to your cart.`
      });
      
      setShowCartPopup(false);
      setSelectedYearForCart(null);
    } catch (error: any) {
      if (error.message?.includes("already in cart")) {
        toast({
          className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
          title: "Already in cart",
          description: "This yearbook is already in your cart.",
          variant: "destructive"
        });
      } else {
        toast({
          className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white",
          title: "Failed to add to cart",
          description: "Something went wrong. Please try again.",
          variant: "destructive"
        });
      }
    }
  };

  const handleViewCart = () => {
    setLocation("/cart");
  };

  // Join School is the single entry point for current students and alumni.
  const handleJoinSchool = () => {
    if (!user) {
      setLoginRedirectContext({
        intent: "join-school",
        schoolId: profileData?.school.id,
      });
      setShowLoginDialog(true);
      return;
    }
    setShowJoinSchoolDialog(true);
  };

  // Lightbox navigation
  const handlePrevImage = () => {
    if (selectedMemoryIndex !== null && selectedMemoryIndex > 0) {
      setSelectedMemoryIndex(selectedMemoryIndex - 1);
    }
  };

  const handleNextImage = () => {
    if (selectedMemoryIndex !== null && selectedMemoryIndex < allMemories.length - 1) {
      setSelectedMemoryIndex(selectedMemoryIndex + 1);
    }
  };

  const handleDeleteMemory = async (memory: Memory) => {
    if (!user?.id || !memory.canDelete || deletingMemoryId) return;
    if (!window.confirm("Delete this memory? This cannot be undone.")) return;
    setDeletingMemoryId(memory.id);
    try {
      const response = await fetch(`/api/memories/${memory.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${user.id}` },
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.message || "Failed to delete memory");
      }
      await queryClient.invalidateQueries({
        queryKey: ["/api/schools", profileData?.school.id, "memories-all"],
      });
      setSelectedMemoryIndex(null);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : "Failed to delete memory");
    } finally {
      setDeletingMemoryId(null);
    }
  };

  // Reset zoom/pan whenever the active image changes
  useEffect(() => {
    setZoom(1);
    setPanX(0);
    setPanY(0);
    setMousePanStart(null);
    setTouchPanStart(null);
    setLastPinchDistance(null);
  }, [selectedMemoryIndex]);

  // Touch/swipe + zoom/pan handlers for mobile
  const minSwipeDistance = 50;

  const getPinchDistance = (touches: React.TouchList) => {
    const dx = touches[0].clientX - touches[1].clientX;
    const dy = touches[0].clientY - touches[1].clientY;
    return Math.sqrt(dx * dx + dy * dy);
  };

  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      setLastPinchDistance(getPinchDistance(e.touches));
      setIsDragging(false);
    } else if (e.touches.length === 1) {
      const touch = e.touches[0];
      if (zoom > 1) {
        setTouchPanStart({ x: touch.clientX, y: touch.clientY, px: panX, py: panY });
      } else {
        // Check for double-tap to zoom in
        const now = Date.now();
        if (now - lastTapTime < 300) {
          setZoom(2.5);
        }
        setLastTapTime(now);
        setTouchEnd(null);
        setTouchStart(touch.clientX);
        setIsDragging(true);
      }
    }
  };

  const onTouchMove = (e: React.TouchEvent) => {
    // Keep the browser/dialog from interpreting pinch and drag gestures as page zoom or scrolling.
    e.preventDefault();
    if (e.touches.length === 2) {
      const dist = getPinchDistance(e.touches);
      if (lastPinchDistance !== null) {
        const ratio = dist / lastPinchDistance;
        setZoom(z => Math.min(5, Math.max(1, z * ratio)));
      }
      setLastPinchDistance(dist);
    } else if (e.touches.length === 1 && zoom > 1 && touchPanStart) {
      const touch = e.touches[0];
      const dx = touch.clientX - touchPanStart.x;
      const dy = touch.clientY - touchPanStart.y;
      setPanX(touchPanStart.px + dx / zoom);
      setPanY(touchPanStart.py + dy / zoom);
    } else if (zoom === 1 && e.touches.length === 1) {
      if (!touchStart) return;
      const currentTouch = e.touches[0].clientX;
      setTouchEnd(currentTouch);
      setDragOffset(currentTouch - touchStart);
    }
  };

  const onTouchEnd = () => {
    // A pinch is a temporary inspection gesture: return the image to its
    // fitted size as soon as either finger is lifted or the gesture is cancelled.
    if (lastPinchDistance !== null) {
      setZoom(1);
      setPanX(0);
      setPanY(0);
      setLastPinchDistance(null);
      setTouchPanStart(null);
      setTouchStart(null);
      setTouchEnd(null);
      setIsDragging(false);
      setDragOffset(0);
      return;
    }
    if (zoom > 1) {
      setTouchPanStart(null);
      return;
    }
    if (!touchStart || !touchEnd) {
      setIsDragging(false);
      setDragOffset(0);
      return;
    }
    
    const distance = touchStart - touchEnd;
    const isLeftSwipe = distance > minSwipeDistance;
    const isRightSwipe = distance < -minSwipeDistance;
    
    if (isLeftSwipe && selectedMemoryIndex !== null && selectedMemoryIndex < allMemories.length - 1) {
      setSelectedMemoryIndex(selectedMemoryIndex + 1);
    } else if (isRightSwipe && selectedMemoryIndex !== null && selectedMemoryIndex > 0) {
      setSelectedMemoryIndex(selectedMemoryIndex - 1);
    }
    
    setIsDragging(false);
    setDragOffset(0);
    setTouchStart(null);
    setTouchEnd(null);
  };

  // Mouse wheel zoom
  const onWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.3 : 0.3;
    setZoom(z => {
      const next = Math.min(5, Math.max(1, z + delta));
      if (next === 1) { setPanX(0); setPanY(0); }
      return next;
    });
  };

  // Mouse drag pan
  const onMouseDown = (e: React.MouseEvent) => {
    if (zoom > 1) {
      e.preventDefault();
      setMousePanStart({ x: e.clientX, y: e.clientY, px: panX, py: panY });
    }
  };

  const onMouseMove = (e: React.MouseEvent) => {
    if (mousePanStart && zoom > 1) {
      const dx = e.clientX - mousePanStart.x;
      const dy = e.clientY - mousePanStart.y;
      setPanX(mousePanStart.px + dx / zoom);
      setPanY(mousePanStart.py + dy / zoom);
    }
  };

  const onMouseUp = () => { setMousePanStart(null); };

  // Double-click to toggle zoom
  const onDoubleClick = () => {
    if (zoom > 1) {
      setZoom(1); setPanX(0); setPanY(0);
    } else {
      setZoom(2.5);
    }
  };

  if (profileLoading) {
    return (
      <div className="w-full max-w-5xl mx-auto p-4 space-y-4">
        <Skeleton className="w-full h-64" />
        <div className="flex gap-4">
          <Skeleton className="h-32 w-32 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-4 w-48" />
          </div>
        </div>
      </div>
    );
  }

  if (!profileData) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Card className="p-6">
          <p className="text-muted-foreground">School not found</p>
        </Card>
      </div>
    );
  }

  const { school } = profileData;
  const bookSearch = yearbookSearchTerm.trim().toLowerCase();
  const sortedBookIds = [
    ...allYearbooks.filter((book) => (book.title + " " + book.year).toLowerCase().includes(bookSearch)).map((book) => ({ id: "yearbook:" + book.id, year: book.year, price: parseFloat(book.price || "0") })),
    ...publicBooks.filter((book) => book.bookType !== "yearbook" && (book.title + " " + (book.publicationYear || "")).toLowerCase().includes(bookSearch)).map((book) => ({ id: "publication:" + book.id, year: Number(book.publicationYear) || 0, price: 0 })),
  ].sort((a, b) => {
    switch (yearbookSortBy) {
      case "year-asc": return a.year - b.year;
      case "price-desc": return b.price - a.price;
      case "price-asc": return a.price - b.price;
      default: return b.year - a.year;
    }
  });
  const bookOrder = new Map(sortedBookIds.map((book, index) => [book.id, index]));
  return (
    <div className={user ? "w-full" : "w-full pt-20"}>
      {!user && (
        <div className="fixed top-0 left-0 right-0 bg-white/10 backdrop-blur-lg border-b border-white/20 shadow-2xl z-30">
          <div className="max-w-7xl mx-auto px-4 h-20 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setLocation("/login")}
              className="flex items-center space-x-3 hover:opacity-80 transition-opacity"
              data-testid="link-logo-home"
            >
              <img src="/assets/tab_logo_good-DMtYn3M_.png" alt="Yearbuk Logo" className="h-12 w-auto" />
              <span className="text-2xl font-bold text-white">Yearbuk</span>
            </button>

            <div className="flex items-center space-x-4">
              <Button
                type="button"
                onClick={() => setShowLoginDialog(true)}
                variant="outline"
                className="bg-white/20 backdrop-blur-lg border border-white/30 text-white hover:bg-white/30"
                data-testid="button-home-login"
              >
                Login
              </Button>
              <Button
                type="button"
                onClick={() => setLocation("/signup")}
                className="bg-gradient-to-r from-blue-500 to-cyan-500 text-white shadow-lg hover:from-blue-600 hover:to-cyan-600 border-0"
                data-testid="button-home-signup"
              >
                Sign Up
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Banner Section */}
      <div className="relative w-full aspect-[3/1] bg-muted overflow-hidden group">
        {school.coverPhoto ? (
          <img
            src={school.coverPhoto}
            alt={`${school.name} cover`}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full bg-blue-600" />
        )}
        {isSchoolOwner && (
          <Button
            variant="secondary"
            size="sm"
            className="absolute top-4 right-4 opacity-0 group-hover:opacity-100 transition-opacity bg-[#0b1d3a] border border-white/15 text-white hover:bg-blue-600"
            onClick={() => setLocation("/orgsettings?tab=profile")}
            data-testid="button-edit-banner"
          >
            <Settings className="h-4 w-4 mr-2" />
            Edit Banner
          </Button>
        )}
      </div>
      {/* School Identity & Info Section */}
      <div className="max-w-5xl mx-auto px-4 mt-6 md:mt-8 relative z-10">
        <div className="flex flex-col md:flex-row gap-4 md:gap-6">
          {/* School Logo */}
          <div className="relative group">
            <Avatar className="h-32 w-32 md:h-40 md:w-40 relative z-10 ring-4 ring-[#07152f] border border-white/15">
              <AvatarImage src={school.logo || undefined} alt={school.name} />
              <AvatarFallback className="text-3xl md:text-4xl">
                {school.name.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            {isSchoolOwner && (
              <Button
                size="sm"
                className="absolute bottom-0 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity bg-blue-600 hover:bg-blue-700 text-white"
                onClick={() => setLocation("/orgsettings?tab=profile")}
                data-testid="button-edit-logo"
              >
                <Settings className="h-4 w-4 mr-2" />
                Edit Logo
              </Button>
            )}
          </div>

          {/* School Info & Stats */}
          <div className="flex-1 rounded-xl p-4 md:p-6 space-y-5 relative z-10 bg-[#0b1d3a] border border-white/10">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div>
                <h1 className="text-2xl md:text-3xl font-bold text-white" data-testid="text-school-name">
                  {school.name}
                </h1>
                <p className="text-xs md:text-sm text-white/55 mt-1" data-testid="text-organization-username">
                  @{school.username}
                </p>
                {school.motto && (
                  <p className="text-muted-foreground italic mt-1">{school.motto}</p>
                )}
              </div>
              {user && (user.userType === "viewer" || user.userType === "user") && !isSchoolOwner && !affiliationsLoading && verifiedSchoolConnections.length === 0 && (
                <Button 
                  onClick={handleJoinSchool}
                  data-testid="button-join-school"
                  className="shrink-0 bg-blue-600 text-white hover:bg-blue-500"
                >
                  Join School
                </Button>
              )}

                {isSchoolOwner && (
                <Button 
                  onClick={() => setLocation("/orgsettings?tab=profile")}
                  data-testid="button-edit-school-info"
                  className="shrink-0 bg-blue-600 hover:bg-blue-700 text-white"
                >
                  <Settings className="h-4 w-4 mr-2" />
                  Edit School Info
                </Button>
              )}
            </div>

            {/* Stats Row */}
            <div className="flex flex-wrap gap-8">
              <div className="text-center" data-testid="stat-memories">
                <div className="text-xl md:text-2xl font-semibold text-white tabular-nums">{stats?.memoriesCount || 0}</div>
                <div className="text-sm text-[#ffffff]">Memories</div>
              </div>
              <div className="text-center" data-testid="stat-yearbooks">
                <div className="text-xl md:text-2xl font-semibold text-white tabular-nums">{stats?.yearbooksCount || 0}</div>
                <div className="text-sm text-[#ffffff]">Yearbooks</div>
              </div>
            </div>

            {/* School Details */}
            <div className="flex flex-wrap gap-x-6 gap-y-3 text-sm text-white/70">
              {school.city && school.country && (
                <div className="flex items-center gap-1">
                  <MapPin className="h-4 w-4 text-white" />
                  <span className="text-white/80">
                    {school.city}{school.state && `, ${school.state}`}, {school.country}
                  </span>
                </div>
              )}
              <div className="flex items-center gap-1">
                <Calendar className="h-4 w-4 text-white" />
                <span className="text-white/80">Founded {school.yearFounded}</span>
              </div>
            </div>

            {school.aboutDescription && (
              <p className="text-sm leading-relaxed text-white/70">{school.aboutDescription}</p>
            )}
          </div>
        </div>

        {/* Tabs Section */}
        <Tabs value={activeTab} onValueChange={handleTabChange} className="mt-6">
          <TabsList className="grid h-auto w-full grid-cols-3 gap-1 rounded-xl border border-white/10 bg-slate-950/40 p-1 text-white shadow-none">
            <TabsTrigger
              value="memories"
              data-testid="tab-memories"
              className="min-h-9 min-w-0 gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-white/60 transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:gap-2 sm:px-3 sm:text-sm data-[state=active]:!bg-blue-600 data-[state=active]:!text-white data-[state=active]:!shadow-none"
            >
              <ImageIcon className="h-4 w-4 shrink-0" />
              Memories
            </TabsTrigger>
            <TabsTrigger 
              value="yearbooks" 
              data-testid="tab-yearbooks"
              className="min-h-9 min-w-0 gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-white/60 transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:gap-2 sm:px-3 sm:text-sm data-[state=active]:!bg-blue-600 data-[state=active]:!text-white data-[state=active]:!shadow-none"
              onClick={(e) => {
                if (isSchoolOwner) {
                  e.preventDefault();
                  e.stopPropagation();
                  setLocation("/yearbooks");
                }
              }}
            >
              <BookOpen className="h-4 w-4 shrink-0" />
              Books
            </TabsTrigger>
            <TabsTrigger
              value="connections"
              data-testid="tab-connections"
              className="min-h-9 min-w-0 gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-white/60 transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 sm:gap-2 sm:px-3 sm:text-sm data-[state=active]:!bg-blue-600 data-[state=active]:!text-white data-[state=active]:!shadow-none"
              onClick={(e) => {
                if (isSchoolOwner) {
                  e.preventDefault();
                  e.stopPropagation();
                  setLocation("/alumni-students");
                }
              }}
            >
              <Users className="h-4 w-4 shrink-0" />
              Connections
            </TabsTrigger>
          </TabsList>

          {/* Connections uses only approved student/alumni affiliations, never legacy alumni verification. */}
          <TabsContent value="connections" className="mt-6">
            {!user ? (
              <Card className="p-8 text-center bg-transparent border border-white/20 shadow-2xl text-white">
                <Users className="h-10 w-10 mx-auto mb-3 text-white/70" />
                <p className="text-white/80">Log in to view your verified connections to {school.name}.</p>
              </Card>
            ) : verifiedSchoolConnections.length === 0 ? (
              <Card className="p-8 text-center bg-transparent border border-white/20 shadow-2xl text-white">
                <Users className="h-10 w-10 mx-auto mb-3 text-white/70" />
                <p className="text-white/80">You do not have any verified connections to {school.name}.</p>
              </Card>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {verifiedSchoolConnections.map(({ affiliation, organization }) => {
                  const endYear = affiliation.relationshipType === "student" ? affiliation.expectedGraduationYear : (affiliation.didNotGraduate ? null : affiliation.graduationYear);
                  return (
                    <Card key={affiliation.id} className="rounded-xl border border-white/15 bg-slate-950/40 text-white shadow-lg transition hover:bg-white/10">
                      <CardContent className="p-4 flex items-start gap-3">
                        <UserCheck className="h-5 w-5 mt-1 text-emerald-300" />
                        <div>
                          <p className="font-semibold">{organization.name}</p>
                          <p className="text-sm text-white/75 capitalize">Verified {affiliation.relationshipType} connection</p>
                          <p className="text-xs text-white/60 mt-1">{affiliation.admissionYear ?? "—"} – {endYear ?? (affiliation.relationshipType === "alumni" && affiliation.didNotGraduate ? "Did not graduate" : "—")}</p>
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
          </TabsContent>

          {/* Memories Tab */}
          <TabsContent value="memories" className="mt-6">
            {isSchoolOwner && (
              <div className="mb-4 flex justify-end">
                <Button
                  className="bg-blue-600 hover:bg-blue-700 text-white"
                  onClick={() => setLocation("/memories")}
                  data-testid="button-manage-memories"
                >
                  <Plus className="h-4 w-4 mr-2" />
                  Manage Memories
                </Button>
              </div>
            )}
            {memoriesLoading ? (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
                {[...Array(8)].map((_, i) => (
                  <Skeleton key={i} className="aspect-square" />
                ))}
              </div>
            ) : allMemories.length === 0 ? (
              <Card className="p-12 text-center bg-transparent backdrop-blur-none border border-white/20 shadow-none text-white">
                <ImageIcon className="h-12 w-12 mx-auto text-muted-foreground mb-4 text-white" />
                <p className="text-muted-foreground text-white">No memories available yet</p>
                {isSchoolOwner && (
                  <Button
                    onClick={() => setLocation("/memories")}
                    className="mt-4 bg-blue-600 hover:bg-blue-700 text-white"
                    data-testid="button-add-first-memory"
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    Add Your First Memory
                  </Button>
                )}
              </Card>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
                {allMemories.map((memory, index) => (
                  <div
                    key={memory.id}
                    className="aspect-square overflow-hidden rounded-md cursor-pointer hover-elevate active-elevate-2 bg-muted"
                    onClick={() => setSelectedMemoryIndex(index)}
                    data-testid={`memory-${index}`}
                  >
                    <img
                      src={getPublicMemoryUrl(memory.imageUrl) || ''}
                      alt={memory.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ))}
              </div>
            )}
          </TabsContent>

          {/* Yearbooks Tab */}
          <TabsContent value="yearbooks" className="mt-6">
            {isSchoolOwner && (
              <div className="mb-4 flex justify-end">
                <Button
                  onClick={() => setLocation("/yearbooks")}
                  data-testid="button-manage-yearbooks"
                >
                  <Plus className="h-4 w-4 mr-2" />
                  Manage Books
                </Button>
              </div>
            )}

            {!isSchoolOwner && (
              <div className="mb-6 flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-muted-foreground h-4 w-4" />
                  <Input
                    type="text"
                    placeholder="Search books by title or year..."
                    value={yearbookSearchTerm}
                    onChange={(e) => setYearbookSearchTerm(e.target.value)}
                    className="pl-10 bg-white/10 backdrop-blur-lg border border-white/20 text-white placeholder:text-white/60"
                    data-testid="input-search-yearbooks"
                  />
                </div>
                <Select value={yearbookSortBy} onValueChange={(value: any) => setYearbookSortBy(value)}>
                  <SelectTrigger className="w-full sm:w-[200px] bg-transparent border border-white/20 text-white" data-testid="select-sort">
                    <ArrowUpDown className="h-4 w-4 mr-2" />
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-blue-600/60 backdrop-blur-lg border border-white/20 text-white">
                    <SelectItem value="year-desc">Newest to Oldest</SelectItem>
                    <SelectItem value="year-asc">Oldest to Newest</SelectItem>
                    <SelectItem value="price-desc">Price: High to Low</SelectItem>
                    <SelectItem value="price-asc">Price: Low to High</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}

            {yearbooksLoading || publicBooksLoading ? (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-64" />)}
              </div>
            ) : allYearbooks.length === 0 && !publicBooks.some((book) => book.bookType !== "yearbook") ? (
              <Card className="p-12 text-center bg-transparent border border-white/20 shadow-2xl text-white">
                <BookOpen className="h-12 w-12 mx-auto text-muted-foreground mb-4 text-white" />
                <p className="text-muted-foreground text-white">No books published yet</p>
                {isSchoolOwner && <Button onClick={() => setLocation("/yearbooks")} className="mt-4"><Plus className="h-4 w-4 mr-2" />Create Your First Book</Button>}
              </Card>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 sm:gap-6">
                {allYearbooks
                  .filter((yearbook) => (yearbook.title + " " + yearbook.year).toLowerCase().includes(yearbookSearchTerm.trim().toLowerCase()))
                  .sort((a, b) => {
                    switch (yearbookSortBy) {
                      case "year-asc": return a.year - b.year;
                      case "price-desc": return parseFloat(b.price || "0") - parseFloat(a.price || "0");
                      case "price-asc": return parseFloat(a.price || "0") - parseFloat(b.price || "0");
                      default: return b.year - a.year;
                    }
                  })
                  .map((yearbook) => {
                    const viewerYearPurchase = viewerPurchases.find((p: any) => p.year === yearbook.year && p.schoolId === profileData?.school.id );
                    const viewerPurchased = !!viewerYearPurchase?.purchased;
                    const accessible = BETA_VERSION || yearbook.isFree || viewerPurchased;
                    const canPurchase = !BETA_VERSION && !yearbook.isFree && !viewerPurchased;
                    return (
                      <div key={yearbook.id} className="relative" style={{ order: bookOrder.get("yearbook:" + yearbook.id) ?? 0 }}>
                        <Button
                          onClick={() => {
                            if (yearbook.isFree || accessible) {
                              if (!user && !yearbook.isFree) { setShowLoginDialog(true); return; }
                              onYearbookOpen?.();
                              setLocation("/yearbook/" + school.id + "/" + yearbook.year + "?yearbookId=" + yearbook.id);
                            } else if (!user) {
                              setShowLoginDialog(true);
                            } else if (canPurchase) {
                              setSelectedYearForCart({ year: yearbook.year.toString(), price: parseFloat(yearbook.price || "0") });
                              setShowCartPopup(true);
                            } else {
                              toast({ className: "bg-red-600/60 backdrop-blur-lg border border-white/20 shadow-2xl text-white", title: "Not available", description: "This yearbook is not yet available for purchase.", variant: "destructive" });
                            }
                          }}
                          disabled={!accessible && !canPurchase}
                          className={"w-full p-0 h-auto flex flex-col items-stretch overflow-hidden transition-all duration-200 " + (accessible ? "bg-slate-950/40 border border-white/15 shadow-none hover:bg-white/10" : canPurchase ? "bg-slate-950/40 border border-blue-400/25 shadow-none hover:bg-white/10" : "bg-slate-950/30 border border-white/10 shadow-none cursor-not-allowed opacity-50")}
                          variant="outline"
                          data-testid={"yearbook-" + yearbook.year}
                        >
                          {yearbook.frontCoverUrl ? (
                            <div className="w-full min-h-48 sm:min-h-64 bg-[#0b1d3a] flex items-center justify-center">
                              <img src={getPublicFrontCoverUrl(yearbook.frontCoverUrl) || ""} alt={yearbook.year + " Front Cover"} className="w-full object-contain max-h-48 sm:max-h-64" loading="lazy" />
                            </div>
                          ) : <div className="w-full h-20 sm:h-24 flex items-center justify-center bg-[#0b1d3a]"><BookOpen className="h-8 w-8 sm:h-10 sm:w-10 text-white/30" /></div>}
                          <div className="p-2 sm:p-3 w-full text-center">
                            <span className={"text-base sm:text-lg font-bold block " + "text-white"}>{yearbook.year}</span>
                            <span className="text-xs mt-1 flex items-center justify-center text-center text-white">
                              {accessible ? <><Eye className="h-2 w-2 sm:h-3 sm:w-3 mr-1 flex-shrink-0 text-white" /><span className="hidden sm:inline text-white">View Yearbook</span><span className="sm:hidden text-white">View</span></> : canPurchase ? <><ShoppingCart className="h-2 w-2 sm:h-3 sm:w-3 mr-1 flex-shrink-0 text-white" /><span className="text-white">{formatPrice(convertPrice(parseFloat(yearbook.price || "0")))}</span></> : null}
                            </span>
                          </div>
                        </Button>
                        {!BETA_VERSION && <div className={"absolute top-0.5 sm:top-1 right-0.5 sm:right-1 px-1 sm:px-1.5 py-0.5 rounded text-xs font-medium " + (viewerPurchased ? "bg-green-100 text-green-800" : yearbook.isFree ? "bg-orange-100 text-orange-800" : "bg-blue-100 text-blue-800")}>{viewerPurchased ? "Purchased" : yearbook.isFree ? "Free" : "For Sale"}</div>}
                      </div>
                    );
                  })}
                {publicBooks
                  .filter((book) => book.bookType !== "yearbook" && (book.title + " " + (book.publicationYear || "")).toLowerCase().includes(yearbookSearchTerm.trim().toLowerCase()))
                  .sort((a, b) => yearbookSortBy === "year-asc" ? (Number(a.publicationYear) || 0) - (Number(b.publicationYear) || 0) : (Number(b.publicationYear) || 0) - (Number(a.publicationYear) || 0))
                  .map((book) => (
                    <Button
                      key={book.id}
                      style={{ order: bookOrder.get("publication:" + book.id) ?? 0 }}
                      type="button"
                      variant="outline"
                      onClick={async () => {
                        if (book.bookType === "yearbuk") {
                          onYearbookOpen?.();
                          setLocation(book.publicUrl || ("/yearbuk/" + school.id + "/" + book.id));
                        } else if (book.bookType === "other" && book.yearbook?.id) {
                          if (!user) { setShowLoginDialog(true); return; }
                          const owned = viewerPurchases.some((purchase: any) => purchase.organizationBookId === book.id && purchase.purchased);
                          if (owned) {
                            onYearbookOpen?.();
                            setLocation(book.publicUrl || ("/yearbook/" + school.id + "/" + book.yearbook.year + "?yearbookId=" + encodeURIComponent(book.yearbook.id)));
                            return;
                          }
                          try {
                            await apiRequest("POST", "/api/cart", {
                              itemType: "other",
                              organizationBookId: book.id,
                              schoolId: school.id,
                              year: book.publicationYear || book.yearbook.year,
                              quantity: 1,
                              price: book.yearbook.price,
                            });
                            toast({ className: "bg-blue-600/60 border border-white/20 text-white", title: "Added to cart", description: book.title + " has been added to your cart." });
                            setLocation("/cart");
                          } catch (error: any) {
                            toast({ className: "bg-red-600/60 border border-white/20 text-white", title: "Could not add publication", description: error?.message || "Please try again.", variant: "destructive" });
                          }
                        } else if (book.fileUrl) {
                          window.open(book.fileUrl, "_blank", "noopener,noreferrer");
                        }
                      }}
                      disabled={book.bookType !== "yearbuk" && !(book.bookType === "other" && book.yearbook?.id) && !book.fileUrl}
                      className="w-full h-full min-w-0 p-0 flex flex-col items-stretch overflow-hidden border border-white/15 bg-slate-950/40 text-white shadow-none transition-colors duration-200 hover:bg-white/10"
                      data-testid={"publication-" + book.id}
                    >
                      <div className="w-full h-48 sm:h-64 bg-[#0b1d3a] flex items-center justify-center overflow-hidden">
                        {book.bookType === "yearbuk" && (book.publishedContent?.featuredSlides?.[0]?.imageUrl || book.builderContent?.featuredSlides?.[0]?.imageUrl || book.publishedContent?.featuredImage || book.builderContent?.featuredImage) ? (
                          <img
                            src={getPublicMemoryUrl(book.publishedContent?.featuredSlides?.[0]?.imageUrl || book.builderContent?.featuredSlides?.[0]?.imageUrl || book.publishedContent?.featuredImage || book.builderContent?.featuredImage) || ""}
                            alt={book.title + " featured image"}
                            className="h-full w-full object-cover"
                            loading="lazy"
                            decoding="async"
                          />
                        ) : book.bookType === "other" && book.yearbook?.frontCoverUrl ? (
                          <img src={getPublicMemoryUrl(book.yearbook.frontCoverUrl) || book.yearbook.frontCoverUrl} alt={book.title + " cover"} className="h-full w-full object-contain" loading="lazy" decoding="async" />
                        ) : book.fileUrl && book.mimeType?.startsWith("image/") ? (
                          <img src={getPublicMemoryUrl(book.fileUrl) || book.fileUrl} alt={book.title} className="h-full w-full object-contain" loading="lazy" decoding="async" />
                        ) : (
                          <BookOpen className="h-10 w-10 text-white/30" />
                        )}
                      </div>
                      <div className="p-2 sm:p-3 w-full text-center">
                        <span className="block text-sm sm:text-base font-semibold line-clamp-2">{book.title}</span>
                        <span className="mt-1 block text-xs text-white">
                          {book.bookType === "yearbuk" ? "Interactive Yearbuk" : book.category === "custom" ? (book.customCategory || "Publication") : ({ magazine: "Magazine", newsletter: "Newsletter", journal: "Journal", anniversary: "Anniversary book", event: "Event publication", special_edition: "Special edition" } as Record<string, string>)[book.category] || "Publication"}
                          {book.publicationYear ? " · " + book.publicationYear : ""}
                        </span>
                        {book.bookType === "other" && (
                          <span className="mt-1 block text-xs font-medium text-white/70">
                            {viewerPurchases.some((purchase: any) => purchase.organizationBookId === book.id && purchase.purchased)
                              ? "Purchased · View"
                              : formatPrice(convertPrice(Number(book.yearbook?.price || 0)))}
                          </span>
                        )}
                      </div>
                    </Button>
                  ))}
              </div>
            )}
          </TabsContent>

        </Tabs>
      </div>

      <MemoryImageDialog
        open={selectedMemoryIndex !== null && !!allMemories[selectedMemoryIndex]}
        onOpenChange={(open) => { if (!open) setSelectedMemoryIndex(null); }}
        title={selectedMemoryIndex !== null ? allMemories[selectedMemoryIndex]?.title || "" : ""}
        schoolName={profileData?.school.name || ""}
        year={selectedMemoryIndex !== null ? allMemories[selectedMemoryIndex]?.year : undefined}
        category={selectedMemoryIndex !== null ? allMemories[selectedMemoryIndex]?.category : undefined}
        uploadedBy={selectedMemoryIndex !== null ? allMemories[selectedMemoryIndex]?.uploadedBy : undefined}
        hasPrevious={selectedMemoryIndex !== null && selectedMemoryIndex > 0}
        hasNext={selectedMemoryIndex !== null && selectedMemoryIndex < allMemories.length - 1}
        onPrevious={handlePrevImage}
        onNext={handleNextImage}
        canDelete={selectedMemoryIndex !== null && !!allMemories[selectedMemoryIndex]?.canDelete}
        onDelete={() => { if (selectedMemoryIndex !== null && allMemories[selectedMemoryIndex]) void handleDeleteMemory(allMemories[selectedMemoryIndex]); }}
        isDeleting={selectedMemoryIndex !== null && deletingMemoryId === allMemories[selectedMemoryIndex]?.id}
        deleteTestId={selectedMemoryIndex !== null ? `button-delete-memory-${allMemories[selectedMemoryIndex]?.id}` : undefined}
        previousTestId="button-prev-image"
        nextTestId="button-next-image"
      >
        {zoom > 1 && (
          <div className="absolute top-2 left-2 z-10 flex items-center gap-2">
            <span className="bg-black/60 text-white text-xs px-2 py-1 rounded-full">
              {Math.round(zoom * 100)}%
            </span>
            <button
              className="bg-black/60 text-white text-xs px-2 py-1 rounded-full hover:bg-black/80"
              onClick={() => { setZoom(1); setPanX(0); setPanY(0); }}
            >
              Reset
            </button>
          </div>
        )}
        <div 
          className="h-[56dvh] sm:h-[68vh] w-full overflow-hidden relative select-none bg-[#0b1d3a] flex items-center"
          style={{
            cursor: zoom > 1 ? (mousePanStart ? 'grabbing' : 'grab') : 'zoom-in',
            touchAction: 'none',
            overscrollBehavior: 'contain',
          }}
          onTouchStart={(e) => { e.preventDefault(); onTouchStart(e); }}
          onTouchMove={onTouchMove}
          onTouchEnd={onTouchEnd}
          onTouchCancel={onTouchEnd}
          onWheel={onWheel}
          onMouseDown={onMouseDown}
          onMouseMove={onMouseMove}
          onMouseUp={onMouseUp}
          onMouseLeave={onMouseUp}
          onDoubleClick={onDoubleClick}
        >
          <div 
            className="flex h-full w-full items-center"
            style={{
              transform: zoom === 1 ? `translateX(calc(-${selectedMemoryIndex * 100}% + ${isDragging ? dragOffset : 0}px))` : `translateX(-${selectedMemoryIndex * 100}%)`,
              transition: isDragging || zoom > 1 ? 'none' : 'transform 0.3s ease-out'
            }}
          >
            {allMemories.map((memory, index) => (
              <div
                key={memory.id}
                className="flex h-full w-full flex-shrink-0 items-center justify-center"
                style={{ width: '100%' }}
              >
                <img
                  src={getPublicMemoryUrl(memory.imageUrl) || ''}
                  alt={memory.title}
                  className="max-h-full max-w-full h-auto w-auto object-contain select-none"
                  draggable={false}
                  style={index === selectedMemoryIndex ? {
                    transform: `scale(${zoom}) translate(${panX}px, ${panY}px)`,
                    transition: mousePanStart || touchPanStart ? 'none' : 'transform 0.15s ease-out',
                    transformOrigin: 'center center',
                  } : undefined}
                />
              </div>
            ))}
          </div>
        </div>

      </MemoryImageDialog>
      {/* Cart Popup */}
      {activeTab === "yearbooks" && showCartPopup && selectedYearForCart && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-[#0b1d3a]/90 border border-white/15 rounded-xl w-full max-w-md p-5 text-white shadow-none">
            <div className="text-center">
              <h3 className="text-lg font-semibold text-white mb-2">
                {school.name} - {selectedYearForCart.year} Academic Yearbook
              </h3>
              <p className="text-white/70 mb-4">
                Yearbook Price: <span className="font-semibold text-blue-400">{formatPrice(convertPrice(selectedYearForCart.price))}</span>
              </p>
              
              <div className="flex flex-col space-y-3">
                <Button 
                  onClick={handleAddToCart}
                  className="w-full bg-blue-600 hover:bg-blue-500 text-white"
                  data-testid="button-add-to-cart"
                >
                  <ShoppingCart className="h-4 w-4 mr-2" />
                  Add to Cart
                </Button>
                
                <Button 
                  onClick={handleViewCart}
                  variant="outline"
                  className="w-full border border-white/15 bg-white/[0.05] text-white hover:bg-white/10 hover:text-white"
                  data-testid="button-view-cart"
                >
                  View Cart
                </Button>
                
                <Button 
                  onClick={() => {
                    setShowCartPopup(false);
                    setSelectedYearForCart(null);
                  }}
                  variant="ghost"
                  className="w-full text-white/70 hover:bg-white/10 hover:text-white"
                  data-testid="button-cancel-cart"
                >
                  Cancel
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Login Dialog for non-authenticated users */}
      <LoginDialog 
        open={showLoginDialog} 
        onOpenChange={setShowLoginDialog}
        redirectContext={loginRedirectContext}
      />
      {user && profileData?.school && (
        <JoinSchoolDialog
          open={showJoinSchoolDialog}
          onClose={() => setShowJoinSchoolDialog(false)}
          school={profileData.school}
          registeredName={user.fullName}
        />
      )}
    </div>
  );
}
