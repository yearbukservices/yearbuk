import { useState, useEffect, useMemo, useRef, type TouchEvent as ReactTouchEvent } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Settings, Award, Plus, Heart, Trash2, ChevronLeft, ChevronRight, X } from "lucide-react";
import type { User as UserType, Memory, School } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import LoadingSplash from "@/components/LoadingSplash";

type MemoryZoomState = {
  scale: number;
  offsetX: number;
  offsetY: number;
};

export default function ProfilePage() {
  const [, setLocation] = useLocation();
  const { user: authUser, isLoading: authLoading } = useAuth();
  const [user, setUser] = useState<UserType | null>(() => authUser as UserType | null);
  const [activeTab, setActiveTab] = useState<"posts" | "tagged">("posts");
  const [selectedPostIndex, setSelectedPostIndex] = useState<number | null>(null);
  const [selectedTaggedIndex, setSelectedTaggedIndex] = useState<number | null>(null);
  const touchStartX = useRef<number | null>(null);
  const memoryZoomRef = useRef<MemoryZoomState>({ scale: 1, offsetX: 0, offsetY: 0 });
  const [memoryZoom, setMemoryZoom] = useState<MemoryZoomState>({ scale: 1, offsetX: 0, offsetY: 0 });
  const [memoryGestureActive, setMemoryGestureActive] = useState(false);
  const pinchStart = useRef<{ distance: number; zoom: MemoryZoomState } | null>(null);
  const panStart = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(null);
  const gestureMode = useRef<"swipe" | "pinch" | "pan" | null>(null);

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
    memory: Memory;
    collection: "posts" | "tagged";
  } | null>(null);
  const { toast } = useToast();

  useEffect(() => {
    resetMemoryInteraction();
  }, [selectedPostIndex, selectedTaggedIndex]);

  useEffect(() => {
    if (authLoading) return;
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
  }, [authUser, authLoading]);

  const { data: schools = [] } = useQuery<School[]>({
    queryKey: ["/api/schools"],
    enabled: !!user,
  });

  const { data: userMemories = [] } = useQuery<Memory[]>({
    queryKey: ["/api/memories/user", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      if (!user?.id) return [];
      const res = await fetch(`/api/memories/user/${user.id}`);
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

  const { data: taggedMemories = [] } = useQuery<Memory[]>({
    queryKey: ["/api/memories/tagged", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      if (!user?.id) return [];
      const res = await fetch(`/api/memories/tagged/${user.id}`);
      if (!res.ok) return [];
      return res.json();
    }
  });

  const publicMemories = useMemo(() => 
    userMemories.filter(m => m.status === 'approved'), 
    [userMemories]
  );

  if (authLoading || !user) return <LoadingSplash />;



  const canDeleteMemory = (memory: Memory): boolean => memory.userId === user.id;


  const requestDeleteMemory = (memory: Memory, collection: "posts" | "tagged") => {
    if (!canDeleteMemory(memory) || deletingMemoryId) return;
    setMemoryPendingDeletion({ memory, collection });
  };

  const handleDeleteMemory = async (memory: Memory, collection: "posts" | "tagged") => {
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
      queryClient.setQueryData<Memory[]>(["/api/memories/user", user.id], (memories) =>
        memories?.filter((item) => item.id !== memory.id),
      );
      queryClient.setQueryData<Memory[]>(["/api/memories/tagged", user.id], (memories) =>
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
        <div className="text-center mb-6 sm:mb-8 space-y-3 sm:space-y-4 [@media(orientation:landscape)_and_(min-width:1024px)]:mb-12 [@media(orientation:landscape)_and_(min-width:1024px)]:space-y-8">
          {/* Profile Picture */}
          <div className="flex justify-center">
            <Avatar className="h-20 w-20 sm:h-24 sm:w-24 [@media(orientation:landscape)_and_(min-width:1024px)]:h-[210px] [@media(orientation:landscape)_and_(min-width:1024px)]:w-[210px]">
              <AvatarImage src={user.profileImage || undefined} />
              <AvatarFallback className="text-xl sm:text-2xl bg-gradient-to-br from-blue-500 to-cyan-500 text-white [@media(orientation:landscape)_and_(min-width:1024px)]:text-6xl">
                {getInitials(user.fullName || user.email)}
              </AvatarFallback>
            </Avatar>
          </div>

          {/* Name & Username */}
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-white mb-1 [@media(orientation:landscape)_and_(min-width:1024px)]:text-6xl">{user.fullName}</h1>
            <p className="text-base text-cyan-300 [@media(orientation:landscape)_and_(min-width:1024px)]:text-3xl">@{user.username}</p>
          </div>

          {/* Stats Row */}
          <div className="flex justify-center gap-10 mt-4 [@media(orientation:landscape)_and_(min-width:1024px)]:gap-20 [@media(orientation:landscape)_and_(min-width:1024px)]:mt-8">
            <div className="text-center">
              <div className="text-xl sm:text-2xl font-bold text-white [@media(orientation:landscape)_and_(min-width:1024px)]:text-5xl">{publicMemories.length}</div>
              <div className="text-sm text-white/60 mt-1 [@media(orientation:landscape)_and_(min-width:1024px)]:text-2xl">Posts</div>
            </div>
            <div className="text-center">
              <div className="text-xl sm:text-2xl font-bold text-white">{taggedMemories.length}</div>
              <div className="text-sm text-white/60 mt-1 [@media(orientation:landscape)_and_(min-width:1024px)]:text-2xl">Tagged</div>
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
                  <Heart className="h-12 w-12 text-white/30 mx-auto mb-4" />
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
                  <Heart className="h-12 w-12 text-white/30 mx-auto mb-4" />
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

      {/* Posts Lightbox */}
      <Dialog open={selectedPostIndex !== null} onOpenChange={() => setSelectedPostIndex(null)}>
        <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-white/15 bg-[#0b1d3a] p-0 text-white shadow-none backdrop-blur-xl [&>button:last-child]:right-4 [&>button:last-child]:top-4 [&>button:last-child]:rounded-full [&>button:last-child]:border [&>button:last-child]:border-white/15 [&>button:last-child]:bg-white/10 [&>button:last-child]:p-2 [&>button:last-child]:text-white [&>button:last-child]:opacity-100 [&>button:last-child]:hover:bg-white/20 [&>button:last-child]:ring-0 [&>button:last-child]:ring-offset-0">
          {selectedPostIndex !== null && publicMemories[selectedPostIndex] && (
            <div className="relative">
              {selectedPostIndex > 0 && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute left-2 top-1/2 -translate-y-1/2 z-10 text-white hover:bg-white/20"
                  onClick={() => setSelectedPostIndex(selectedPostIndex - 1)}
                >
                  <ChevronLeft className="h-6 w-6" />
                </Button>
              )}
              {selectedPostIndex < publicMemories.length - 1 && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute right-2 top-1/2 -translate-y-1/2 z-10 text-white hover:bg-white/20"
                  onClick={() => setSelectedPostIndex(selectedPostIndex + 1)}
                >
                  <ChevronRight className="h-6 w-6" />
                </Button>
              )}
              <div
                className="overflow-hidden bg-[#07152f] px-2 pt-2 sm:px-4 sm:pt-4"
                style={{ touchAction: "none" }}
                onTouchStart={handleMemoryTouchStart}
                onTouchMove={handleMemoryTouchMove}
                onTouchEnd={(event) => handleMemoryTouchEnd(event, "posts")}
                onTouchCancel={resetMemoryInteraction}
              >
                <div
                  className="flex transition-transform duration-300 ease-out"
                  style={{ transform: `translateX(-${selectedPostIndex * 100}%)` }}
                >
                  {publicMemories.map((memory, index) => (
                    <div key={memory.id} className="w-full flex-shrink-0">
                      <img
                        src={memory.imageUrl || ''}
                        alt={memory.title}
                        className="mx-auto w-full h-auto max-h-[68vh] object-contain select-none pointer-events-none"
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
              <div className="border-t border-white/10 bg-[#0b1d3a] p-5 sm:p-6">
                <h3 className="font-semibold text-lg tracking-tight text-white">{publicMemories[selectedPostIndex].title}</h3>
                {publicMemories[selectedPostIndex].description && (
                  <p className="mt-2 text-sm leading-relaxed text-white/70">{publicMemories[selectedPostIndex].description}</p>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-white/60">
                  {publicMemories[selectedPostIndex].eventDate && (
                    <span>{publicMemories[selectedPostIndex].eventDate}</span>
                  )}
                  {publicMemories[selectedPostIndex].category && (
                    <>
                      <span>•</span>
                      <span className="capitalize">{publicMemories[selectedPostIndex].category}</span>
                    </>
                  )}
                </div>
                <p className="mt-3 text-sm text-white/65">
                  <span className="font-medium text-white">School:</span>{" "}
                  {getMemorySchoolName(publicMemories[selectedPostIndex])}
                </p>
                {canDeleteMemory(publicMemories[selectedPostIndex]) && (
                  <div className="mt-5 flex justify-end">
                    <Button
                      variant="destructive"
                      size="sm"
                      className="rounded-xl border border-red-400/20 bg-red-500/90 text-white shadow-none transition-colors hover:bg-red-500"
                      onClick={() => requestDeleteMemory(publicMemories[selectedPostIndex], "posts")}
                      disabled={deletingMemoryId === publicMemories[selectedPostIndex].id}
                      data-testid={`button-delete-memory-lightbox-${publicMemories[selectedPostIndex].id}`}
                    >
                      <Trash2 className="h-4 w-4 mr-2" />
                      {deletingMemoryId === publicMemories[selectedPostIndex].id ? "Deleting..." : "Delete memory"}
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Tagged Lightbox */}
      <Dialog open={selectedTaggedIndex !== null} onOpenChange={() => setSelectedTaggedIndex(null)}>
        <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto rounded-2xl border border-white/15 bg-[#0b1d3a] p-0 text-white shadow-none backdrop-blur-xl [&>button:last-child]:right-4 [&>button:last-child]:top-4 [&>button:last-child]:rounded-full [&>button:last-child]:border [&>button:last-child]:border-white/15 [&>button:last-child]:bg-white/10 [&>button:last-child]:p-2 [&>button:last-child]:text-white [&>button:last-child]:opacity-100 [&>button:last-child]:hover:bg-white/20 [&>button:last-child]:ring-0 [&>button:last-child]:ring-offset-0">
          {selectedTaggedIndex !== null && taggedMemories[selectedTaggedIndex] && (
            <div className="relative">
              {selectedTaggedIndex > 0 && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute left-2 top-1/2 -translate-y-1/2 z-10 text-white hover:bg-white/20"
                  onClick={() => setSelectedTaggedIndex(selectedTaggedIndex - 1)}
                >
                  <ChevronLeft className="h-6 w-6" />
                </Button>
              )}
              {selectedTaggedIndex < taggedMemories.length - 1 && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute right-2 top-1/2 -translate-y-1/2 z-10 text-white hover:bg-white/20"
                  onClick={() => setSelectedTaggedIndex(selectedTaggedIndex + 1)}
                >
                  <ChevronRight className="h-6 w-6" />
                </Button>
              )}
              <div
                className="overflow-hidden"
                style={{ touchAction: "none" }}
                onTouchStart={handleMemoryTouchStart}
                onTouchMove={handleMemoryTouchMove}
                onTouchEnd={(event) => handleMemoryTouchEnd(event, "tagged")}
                onTouchCancel={clearMemoryGesture}
              >
                <div
                  className="flex transition-transform duration-300 ease-out"
                  style={{ transform: `translateX(-${selectedTaggedIndex * 100}%)` }}
                >
                  {taggedMemories.map((memory, index) => (
                    <div key={memory.id} className="w-full flex-shrink-0">
                      <img
                        src={memory.imageUrl || ''}
                        alt={memory.title}
                        className="w-full h-auto max-h-[70vh] object-contain select-none pointer-events-none"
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
              <div className="p-4">
                <h3 className="font-semibold text-lg text-white">{taggedMemories[selectedTaggedIndex].title}</h3>
                {taggedMemories[selectedTaggedIndex].description && (
                  <p className="text-sm text-white/70 mt-2">{taggedMemories[selectedTaggedIndex].description}</p>
                )}
                <div className="flex gap-2 mt-3 text-sm text-white/70">
                  {taggedMemories[selectedTaggedIndex].eventDate && (
                    <span>{taggedMemories[selectedTaggedIndex].eventDate}</span>
                  )}
                  {taggedMemories[selectedTaggedIndex].category && (
                    <>
                      <span>•</span>
                      <span className="capitalize">{taggedMemories[selectedTaggedIndex].category}</span>
                    </>
                  )}
                </div>
                <p className="text-sm text-white/70 mt-2">
                  <span className="font-medium text-white">School:</span>{" "}
                  {getMemorySchoolName(taggedMemories[selectedTaggedIndex])}
                </p>
                {canDeleteMemory(taggedMemories[selectedTaggedIndex]) && (
                  <div className="mt-4 flex justify-end">
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => requestDeleteMemory(taggedMemories[selectedTaggedIndex], "tagged")}
                      disabled={deletingMemoryId === taggedMemories[selectedTaggedIndex].id}
                      data-testid={`button-delete-memory-tagged-lightbox-${taggedMemories[selectedTaggedIndex].id}`}
                    >
                      <Trash2 className="h-4 w-4 mr-2" />
                      {deletingMemoryId === taggedMemories[selectedTaggedIndex].id ? "Deleting..." : "Delete memory"}
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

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
