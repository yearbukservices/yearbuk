import { useState, useEffect, useMemo, useRef, type TouchEvent as ReactTouchEvent } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Settings, Award, Plus, Heart, Trash2 } from "lucide-react";
import type { User as UserType, Memory, School } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import LoadingSplash from "@/components/LoadingSplash";
import { MemoryImageDialog } from "@/components/MemoryImageDialog";

type MemoryWithPermissions = Memory & { canDelete?: boolean };

type MemoryZoomState = {
  scale: number;
  offsetX: number;
  offsetY: number;
};

function readProfileProgress(key?: string): Record<string, any> { if (!key) return {}; try { return JSON.parse(localStorage.getItem(key) || "{}"); } catch { return {}; } }

export default function ProfilePage({ persistenceKey, isActive = true }: { persistenceKey?: string; isActive?: boolean } = {}) {
  const [, setLocation] = useLocation();
  const { user: authUser, isLoading: authLoading } = useAuth();
  const [user, setUser] = useState<UserType | null>(() => authUser as UserType | null);
  const [activeTab, setActiveTab] = useState<"posts" | "tagged">(() => readProfileProgress(persistenceKey).activeTab || "posts");
  const [selectedPostIndex, setSelectedPostIndex] = useState<number | null>(() => readProfileProgress(persistenceKey).selectedPostIndex ?? null);
  const [selectedTaggedIndex, setSelectedTaggedIndex] = useState<number | null>(() => readProfileProgress(persistenceKey).selectedTaggedIndex ?? null);
  const touchStartX = useRef<number | null>(null);
  const memoryZoomRef = useRef<MemoryZoomState>({ scale: 1, offsetX: 0, offsetY: 0 });
  const [memoryZoom, setMemoryZoom] = useState<MemoryZoomState>({ scale: 1, offsetX: 0, offsetY: 0 });
  const [memoryGestureActive, setMemoryGestureActive] = useState(false);
  const pinchStart = useRef<{ distance: number; zoom: MemoryZoomState } | null>(null);
  const panStart = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const gestureMode = useRef<"swipe" | "pinch" | "pan" | null>(null);

  useEffect(() => { if (!persistenceKey) return; try { localStorage.setItem(persistenceKey, JSON.stringify({ activeTab, selectedPostIndex, selectedTaggedIndex })); } catch {} }, [persistenceKey, activeTab, selectedPostIndex, selectedTaggedIndex]);

  const updateMemoryZoom = (nextZoom: MemoryZoomState) => {
    memoryZoomRef.current = nextZoom;
    setMemoryZoom(nextZoom);
  };

  const resetMemoryZoom = () => {
    updateMemoryZoom({ scale: 1, offsetX: 0, offsetY: 0 });
  };

  const clearMemoryGesture = () => {
    touchStartX.current = null;
    pinchStart.current = null;
    panStart.current = null;
    gestureMode.current = null;
  };

  const resetMemoryInteraction = () => {
    clearMemoryGesture();
    setMemoryGestureActive(false);
    resetMemoryZoom();
  };

  const getTouchDistance = (event: ReactTouchEvent) => {
    const firstTouch = event.touches[0];
    const secondTouch = event.touches[1];
    if (!firstTouch || !secondTouch) return 0;

    return Math.hypot(
      secondTouch.clientX - firstTouch.clientX,
      secondTouch.clientY - firstTouch.clientY,
    );
  };

  const handleMemoryTouchStart = (event: ReactTouchEvent) => {
    if (event.touches.length >= 2) {
      const distance = getTouchDistance(event);
      if (distance > 0) {
        pinchStart.current = { distance, zoom: memoryZoomRef.current };
        gestureMode.current = "pinch";
        setMemoryGestureActive(true);
        touchStartX.current = null;
        panStart.current = null;
      }
      return;
    }

    const touch = event.touches[0];
    if (!touch) return;

    if (memoryZoomRef.current.scale > 1) {
      panStart.current = {
        x: touch.clientX,
        y: touch.clientY,
        offsetX: memoryZoomRef.current.offsetX,
        offsetY: memoryZoomRef.current.offsetY,
      };
      gestureMode.current = "pan";
      setMemoryGestureActive(true);
      return;
    }

    touchStartX.current = touch.clientX;
    gestureMode.current = "swipe";
  };

  const handleMemoryTouchMove = (event: ReactTouchEvent) => {
    if (event.touches.length >= 2 && pinchStart.current) {
      event.preventDefault();
      const distance = getTouchDistance(event);
      if (!distance) return;

      const rawScale = pinchStart.current.zoom.scale * (distance / pinchStart.current.distance);
      const nextScale = rawScale < 1
        ? 1 - Math.min(0.3, (1 - rawScale) * 0.4)
        : 1 + Math.min(0.75, (rawScale - 1) * 0.4);
      updateMemoryZoom({ ...pinchStart.current.zoom, scale: nextScale });
      return;
    }

    if (gestureMode.current === "pan" && panStart.current && event.touches[0]) {
      event.preventDefault();
      const touch = event.touches[0];
      const zoom = memoryZoomRef.current;
      const maxOffsetX = (window.innerWidth * (zoom.scale - 1)) / 2;
      const maxOffsetY = (window.innerHeight * (zoom.scale - 1)) / 2;
      const nextOffsetX = panStart.current.offsetX + touch.clientX - panStart.current.x;
      const nextOffsetY = panStart.current.offsetY + touch.clientY - panStart.current.y;

      updateMemoryZoom({
        ...zoom,
        offsetX: Math.min(maxOffsetX, Math.max(-maxOffsetX, nextOffsetX)),
        offsetY: Math.min(maxOffsetY, Math.max(-maxOffsetY, nextOffsetY)),
      });
    }
  };

  const handleMemoryTouchEnd = (event: ReactTouchEvent, collection: "posts" | "tagged") => {
    if (pinchStart.current || gestureMode.current === "pan") {
      resetMemoryInteraction();
      return;
    }

    const startX = touchStartX.current;
    const endX = event.changedTouches[0]?.clientX;
    clearMemoryGesture();

    if (startX === null || endX === undefined || memoryZoomRef.current.scale > 1) return;

    const distance = startX - endX;
    if (Math.abs(distance) < 50) return;

    resetMemoryZoom();
    if (collection === "posts") {
      setSelectedPostIndex(current => {
        if (current === null) return current;
        return distance > 0
          ? Math.min(current + 1, publicMemories.length - 1)
          : Math.max(current - 1, 0);
      });
    } else {
      setSelectedTaggedIndex(current => {
        if (current === null) return current;
        return distance > 0
          ? Math.min(current + 1, taggedMemories.length - 1)
          : Math.max(current - 1, 0);
      });
    }
  };
  const [deletingMemoryId, setDeletingMemoryId] = useState<string | null>(null);
  const [memoryPendingDeletion, setMemoryPendingDeletion] = useState<{
    memory: MemoryWithPermissions;
    collection: "posts" | "tagged";
  } | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    resetMemoryInteraction();
  }, [selectedPostIndex, selectedTaggedIndex]);

  useEffect(() => {
    if (!isActive || authLoading) return;
    if (!authUser) {
      setUser(null);
      return;
    }

    setUser(authUser as UserType);
    fetch(`/api/users/${authUser.id}`)
      .then(res => {
        if (!res.ok) throw new Error("Failed to refresh user data");
        return res.json();
      })
      .then(updatedUser => {
        setUser(updatedUser);
        localStorage.setItem("user", JSON.stringify(updatedUser));
      })
      .catch(err => console.error("Failed to refresh user data:", err));
  }, [authUser, authLoading, isActive]);

  const { data: schools = [] } = useQuery<School[]>({
    queryKey: ["/api/schools"],
    enabled: !!user && isActive,
  });

  const { data: userMemories = [] } = useQuery<MemoryWithPermissions[]>({
    queryKey: ["/api/memories/user", user?.id],
    enabled: !!user?.id && isActive,
    queryFn: async () => {
      if (!user?.id) return [];
      const res = await fetch(`/api/memories/user/${user.id}`, { headers: { Authorization: `Bearer ${user.id}` } });
      if (!res.ok) return [];
      return res.json();
    }
  });

  const getSchoolLogo = (schoolName: string): string | null => {
    const school = schools.find(s => s.name === schoolName);
    return school?.logo || null;
  };

  const getSchoolUsername = (schoolName: string): string | null => {
    const school = schools.find(s => s.name === schoolName);
    return school?.username || null;
  };

  const getMemorySchoolName = (memory: Memory): string =>
    schools.find((school) => school.id === memory.schoolId)?.name || "Unknown school";

  const { data: taggedMemories = [] } = useQuery<MemoryWithPermissions[]>({
    queryKey: ["/api/memories/tagged", user?.id],
    enabled: !!user?.id && isActive,
    queryFn: async () => {
      if (!user?.id) return [];
      const res = await fetch(`/api/memories/tagged/${user.id}`, { headers: { Authorization: `Bearer ${user.id}` } });
      if (!res.ok) return [];
      return res.json();
    }
  });

  const publicMemories = useMemo(() => 
    userMemories.filter(m => m.status === 'approved'), 
    [userMemories]
  );

  if (authLoading || !user) return <LoadingSplash />;



  const canDeleteMemory = (memory: MemoryWithPermissions): boolean => memory.canDelete === true;


  const requestDeleteMemory = (memory: MemoryWithPermissions, collection: "posts" | "tagged") => {
    if (!canDeleteMemory(memory) || deletingMemoryId) return;
    setMemoryPendingDeletion({ memory, collection });
  };

  const handleDeleteMemory = async (memory: MemoryWithPermissions, collection: "posts" | "tagged") => {
    if (!canDeleteMemory(memory) || deletingMemoryId) return;
    setDeletingMemoryId(memory.id);
    try {
      const response = await fetch("/api/memories/" + memory.id, {
        method: "DELETE",
        headers: { Authorization: "Bearer " + user.id },
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.message || "Failed to delete memory");
      }
      queryClient.setQueryData<MemoryWithPermissions[]>(["/api/memories/user", user.id], (memories) =>
        memories?.filter((item) => item.id !== memory.id),
      );
      queryClient.setQueryData<MemoryWithPermissions[]>(["/api/memories/tagged", user.id], (memories) =>
        memories?.filter((item) => item.id !== memory.id),
      );
      if (collection === "posts") setSelectedPostIndex(null);
      else setSelectedTaggedIndex(null);
      toast({
        title: "Memory deleted",
        description: "The memory was removed from your profile.",
      });
    } catch (error) {
      toast({
        title: "Could not delete memory",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setDeletingMemoryId(null);
    }
  };


  const getInitials = (name: string) => name.split(' ').map(n => n[0]).join('').toUpperCase();

  return (
    <div className="min-h-screen  py-8">
      <div className="w-full max-w-4xl mx-auto px-0 sm:px-4">
        {/* Header Section */}
        <div className="text-center mb-6 sm:mb-8 space-y-3 sm:space-y-4 [@media(orientation:landscape)_and_(min-width:1024px)]:mb-8 [@media(orientation:landscape)_and_(min-width:1024px)]:space-y-5">
          {/* Profile Picture */}
          <div className="flex justify-center">
            <Avatar className="h-20 w-20 sm:h-24 sm:w-24 [@media(orientation:landscape)_and_(min-width:1024px)]:h-36 [@media(orientation:landscape)_and_(min-width:1024px)]:w-36">
              <AvatarImage src={user.profileImage || undefined} />
              <AvatarFallback className="text-xl sm:text-2xl bg-gradient-to-br from-blue-500 to-cyan-500 text-white [@media(orientation:landscape)_and_(min-width:1024px)]:text-4xl">
                {getInitials(user.fullName || user.email)}
              </AvatarFallback>
            </Avatar>
          </div>

          {/* Name & Username */}
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-white mb-1 [@media(orientation:landscape)_and_(min-width:1024px)]:text-4xl">{user.fullName}</h1>
            <p className="text-base text-cyan-300 [@media(orientation:landscape)_and_(min-width:1024px)]:text-xl">@{user.username}</p>
          </div>

          {/* Stats Row */}
          <div className="flex justify-center gap-10 mt-4 [@media(orientation:landscape)_and_(min-width:1024px)]:gap-14 [@media(orientation:landscape)_and_(min-width:1024px)]:mt-6">
            <div className="text-center">
              <div className="text-xl sm:text-2xl font-bold text-white [@media(orientation:landscape)_and_(min-width:1024px)]:text-3xl">{publicMemories.length}</div>
              <div className="text-sm text-white/60 mt-1 [@media(orientation:landscape)_and_(min-width:1024px)]:text-lg">Posts</div>
            </div>
            <div className="text-center">
              <div className="text-xl sm:text-2xl font-bold text-white">{taggedMemories.length}</div>
              <div className="text-sm text-white/60 mt-1 [@media(orientation:landscape)_and_(min-width:1024px)]:text-lg">Tagged</div>
            </div>
          </div>

        </div>

        {/* Tab Navigation */}
        <div className="flex justify-center gap-8 mb-3 sm:mb-4 border-b border-white/10">
          {["posts", "tagged"].map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab as typeof activeTab)}
              className={`py-3 px-3 font-medium transition-colors relative capitalize ${
                activeTab === tab
                  ? "text-white"
                  : "text-white/50 hover:text-white/70"
              }`}
              data-testid={`tab-${tab}`}
            >
              {tab}
              {activeTab === tab && (
                <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-cyan-400 to-blue-400" />
              )}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        <div>
          {/* Posts Tab */}
          {activeTab === "posts" && (
            <div>
              {publicMemories.length === 0 ? (
                <div className="text-center py-12">
                  <p className="text-white/60">No posts yet</p>
                </div>
              ) : (<>
                <div className="grid grid-cols-3 gap-[2px] sm:gap-1">
                  {publicMemories.map((memory) => (
                    <Card
                      key={memory.id}
                      className="rounded-none border-0 bg-transparent shadow-none overflow-hidden cursor-pointer"
                      onClick={() => setSelectedPostIndex(publicMemories.findIndex((item) => item.id === memory.id))}
                      data-testid={`card-memory-${memory.id}`}
                    >
                      <CardContent className="p-0 aspect-square">
                        {memory.imageUrl ? (
                          <img
                            src={memory.imageUrl}
                            alt={memory.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full bg-white/5 flex items-center justify-center">
                            <Heart className="h-8 w-8 text-white/30" />
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </>)}
            </div>
          )}

          {/* Tagged Tab */}
          {activeTab === "tagged" && (
            <div>
              {taggedMemories.length === 0 ? (
                <div className="text-center py-12">
                  <p className="text-white/60">No tagged memories yet</p>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-[2px] sm:gap-1">
                  {taggedMemories.map((memory, index) => (
                    <Card 
                      key={memory.id}
                      className="rounded-none border-0 bg-transparent shadow-none overflow-hidden cursor-pointer"
                      onClick={() => setSelectedTaggedIndex(index)}
                      data-testid={`card-tagged-${memory.id}`}
                    >
                      <CardContent className="p-0 aspect-square">
                        {memory.imageUrl ? (
                          <img 
                            src={memory.imageUrl} 
                            alt={memory.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full bg-white/5 flex items-center justify-center">
                            <Heart className="h-8 w-8 text-white/30" />
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Shared memory image dialog for profile posts */}
      <MemoryImageDialog
        open={selectedPostIndex !== null && !!publicMemories[selectedPostIndex]}
        onOpenChange={(open) => { if (!open) setSelectedPostIndex(null); }}
        title={selectedPostIndex !== null ? publicMemories[selectedPostIndex]?.title || "" : ""}
        schoolName={selectedPostIndex !== null && publicMemories[selectedPostIndex] ? getMemorySchoolName(publicMemories[selectedPostIndex]) : ""}
        year={selectedPostIndex !== null ? publicMemories[selectedPostIndex]?.year : undefined}
        category={selectedPostIndex !== null ? publicMemories[selectedPostIndex]?.category : undefined}
        uploadedBy={selectedPostIndex !== null ? publicMemories[selectedPostIndex]?.uploadedBy : undefined}
        hasPrevious={selectedPostIndex !== null && selectedPostIndex > 0}
        hasNext={selectedPostIndex !== null && selectedPostIndex < publicMemories.length - 1}
        onPrevious={() => setSelectedPostIndex(current => current === null ? current : Math.max(0, current - 1))}
        onNext={() => setSelectedPostIndex(current => current === null ? current : Math.min(publicMemories.length - 1, current + 1))}
        canDelete={selectedPostIndex !== null && !!publicMemories[selectedPostIndex] && canDeleteMemory(publicMemories[selectedPostIndex])}
        onDelete={() => { if (selectedPostIndex !== null && publicMemories[selectedPostIndex]) requestDeleteMemory(publicMemories[selectedPostIndex], "posts"); }}
        isDeleting={selectedPostIndex !== null && deletingMemoryId === publicMemories[selectedPostIndex]?.id}
        deleteTestId={selectedPostIndex !== null ? `button-delete-memory-lightbox-${publicMemories[selectedPostIndex]?.id}` : undefined}
        previousTestId="button-prev-post-image"
        nextTestId="button-next-post-image"
      >
        <div
          className="h-[56dvh] sm:h-[68vh] w-full overflow-hidden bg-[#0b1d3a]"
          style={{ touchAction: "none" }}
          onTouchStart={handleMemoryTouchStart}
          onTouchMove={handleMemoryTouchMove}
          onTouchEnd={(event) => handleMemoryTouchEnd(event, "posts")}
          onTouchCancel={resetMemoryInteraction}
        >
          <div
            className="flex h-full transition-transform duration-300 ease-out"
            style={{ transform: `translateX(-${selectedPostIndex * 100}%)` }}
          >
            {publicMemories.map((memory, index) => (
              <div key={memory.id} className="flex h-full w-full flex-shrink-0 items-center justify-center">
                <img
                  src={memory.imageUrl || ''}
                  alt={memory.title}
                  className="mx-auto h-auto max-h-full max-w-full w-auto object-contain select-none pointer-events-none"
                  style={index === selectedPostIndex ? {
                    transform: "translate(" + memoryZoom.offsetX + "px, " + memoryZoom.offsetY + "px) scale(" + memoryZoom.scale + ")",
                    transformOrigin: "center center",
                    transition: memoryGestureActive ? "none" : "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)",
                    willChange: "transform",
                  } : undefined}
                  draggable={false}
                />
              </div>
            ))}
          </div>
        </div>

      </MemoryImageDialog>

      {/* Shared memory image dialog for tagged memories */}
      <MemoryImageDialog
        open={selectedTaggedIndex !== null && !!taggedMemories[selectedTaggedIndex]}
        onOpenChange={(open) => { if (!open) setSelectedTaggedIndex(null); }}
        title={selectedTaggedIndex !== null ? taggedMemories[selectedTaggedIndex]?.title || "" : ""}
        schoolName={selectedTaggedIndex !== null && taggedMemories[selectedTaggedIndex] ? getMemorySchoolName(taggedMemories[selectedTaggedIndex]) : ""}
        year={selectedTaggedIndex !== null ? taggedMemories[selectedTaggedIndex]?.year : undefined}
        category={selectedTaggedIndex !== null ? taggedMemories[selectedTaggedIndex]?.category : undefined}
        uploadedBy={selectedTaggedIndex !== null ? taggedMemories[selectedTaggedIndex]?.uploadedBy : undefined}
        hasPrevious={selectedTaggedIndex !== null && selectedTaggedIndex > 0}
        hasNext={selectedTaggedIndex !== null && selectedTaggedIndex < taggedMemories.length - 1}
        onPrevious={() => setSelectedTaggedIndex(current => current === null ? current : Math.max(0, current - 1))}
        onNext={() => setSelectedTaggedIndex(current => current === null ? current : Math.min(taggedMemories.length - 1, current + 1))}
        canDelete={selectedTaggedIndex !== null && !!taggedMemories[selectedTaggedIndex] && canDeleteMemory(taggedMemories[selectedTaggedIndex])}
        onDelete={() => { if (selectedTaggedIndex !== null && taggedMemories[selectedTaggedIndex]) requestDeleteMemory(taggedMemories[selectedTaggedIndex], "tagged"); }}
        isDeleting={selectedTaggedIndex !== null && deletingMemoryId === taggedMemories[selectedTaggedIndex]?.id}
        deleteTestId={selectedTaggedIndex !== null ? `button-delete-memory-tagged-lightbox-${taggedMemories[selectedTaggedIndex]?.id}` : undefined}
        previousTestId="button-prev-tagged-image"
        nextTestId="button-next-tagged-image"
      >
        <div
          className="h-[56dvh] sm:h-[68vh] w-full overflow-hidden bg-[#0b1d3a]"
          style={{ touchAction: "none" }}
          onTouchStart={handleMemoryTouchStart}
          onTouchMove={handleMemoryTouchMove}
          onTouchEnd={(event) => handleMemoryTouchEnd(event, "tagged")}
          onTouchCancel={clearMemoryGesture}
        >
          <div
            className="flex h-full transition-transform duration-300 ease-out"
            style={{ transform: `translateX(-${selectedTaggedIndex * 100}%)` }}
          >
            {taggedMemories.map((memory, index) => (
              <div key={memory.id} className="flex h-full w-full flex-shrink-0 items-center justify-center">
                <img
                  src={memory.imageUrl || ''}
                  alt={memory.title}
                  className="mx-auto h-auto max-h-full max-w-full w-auto object-contain select-none pointer-events-none"
                  style={index === selectedTaggedIndex ? {
                    transform: "translate(" + memoryZoom.offsetX + "px, " + memoryZoom.offsetY + "px) scale(" + memoryZoom.scale + ")",
                    transformOrigin: "center center",
                    transition: "transform 50ms linear",
                    willChange: "transform",
                  } : undefined}
                  draggable={false}
                />
              </div>
            ))}
          </div>
        </div>

      </MemoryImageDialog>

      <AlertDialog
        open={memoryPendingDeletion !== null}
        onOpenChange={(open) => {
          if (!open && !deletingMemoryId) setMemoryPendingDeletion(null);
        }}
      >
        <AlertDialogContent className="rounded-2xl border border-white/15 bg-[#0b1d3a] text-white shadow-none backdrop-blur-xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete memory?</AlertDialogTitle>
            <AlertDialogDescription className="text-white/70">
              Are you sure you want to delete this memory? This action cannot be undone.
              {memoryPendingDeletion && (
                <span className="mt-2 block font-medium text-white">
                  “{memoryPendingDeletion.memory.title}”
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              className="rounded-xl border border-white/15 bg-white/[0.05] text-white hover:bg-white/10"
              data-testid="button-cancel-delete-memory"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="button-confirm-delete-memory"
              onClick={() => {
                if (!memoryPendingDeletion) return;
                const pendingDeletion = memoryPendingDeletion;
                setMemoryPendingDeletion(null);
                void handleDeleteMemory(pendingDeletion.memory, pendingDeletion.collection);
              }}
            >
              <Trash2 className="h-4 w-4 mr-2" />
              Delete memory
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
