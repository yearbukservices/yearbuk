import { useState, useMemo, useRef, useEffect, type TouchEvent as ReactTouchEvent } from "react";
import { useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { LoginDialog } from "@/components/LoginDialog";
import logoImage from "@assets/logo_background_null.png";
import { Heart, ArrowLeft, Trash2 } from "lucide-react";
import type { Memory, School } from "@shared/schema";
import { MemoryImageDialog } from "@/components/MemoryImageDialog";

type MemoryWithPermissions = Memory & { canDelete?: boolean };

interface PublicUser {
  id: string;
  username: string;
  fullName: string;
  profileImage: string | null;
  userType: string;
}

interface PublicViewerProfileProps {
  username: string;
  onBack?: () => void;
  inDashboard?: boolean;
  persistenceKey?: string;
}

function readPublicViewerProgress(key?: string): Record<string, any> { if (!key) return {}; try { return JSON.parse(localStorage.getItem(key) || "{}"); } catch { return {}; } }

export default function PublicViewerProfile({ username, onBack, inDashboard = false, persistenceKey }: PublicViewerProfileProps) {
  const [, setLocation] = useLocation();
  const [loginDialogOpen, setLoginDialogOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"posts" | "tagged">(() => readPublicViewerProgress(persistenceKey).activeTab || "posts");
  const [selectedPostIndex, setSelectedPostIndex] = useState<number | null>(() => readPublicViewerProgress(persistenceKey).selectedPostIndex ?? null);
  const [selectedTaggedIndex, setSelectedTaggedIndex] = useState<number | null>(() => readPublicViewerProgress(persistenceKey).selectedTaggedIndex ?? null);
  const [deletingMemoryId, setDeletingMemoryId] = useState<string | null>(null);
  const [memoryPendingDeletion, setMemoryPendingDeletion] = useState<{ memory: MemoryWithPermissions; collection: "posts" | "tagged" } | null>(null);
  const touchStartX = useRef<number | null>(null);
  useEffect(() => { if (!persistenceKey) return; try { localStorage.setItem(persistenceKey, JSON.stringify({ activeTab, selectedPostIndex, selectedTaggedIndex })); } catch {} }, [persistenceKey, activeTab, selectedPostIndex, selectedTaggedIndex]);

  const currentUser = useMemo(() => {
    try {
      return JSON.parse(localStorage.getItem("user") || "null") as { id?: string; schoolId?: string; userType?: string } | null;
    } catch {
      return null;
    }
  }, []);

  const handleMemoryTouchStart = (event: ReactTouchEvent) => {
    touchStartX.current = event.touches[0]?.clientX ?? null;
  };

  const handleMemoryTouchEnd = (event: ReactTouchEvent, collection: "posts" | "tagged") => {
    const startX = touchStartX.current;
    const endX = event.changedTouches[0]?.clientX;
    touchStartX.current = null;

    if (startX === null || endX === undefined) return;

    const distance = startX - endX;
    if (Math.abs(distance) < 50) return;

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

  const { data: profileUser, isLoading, isError } = useQuery<PublicUser>({
    queryKey: ["/api/users/by-username", username],
    queryFn: async () => {
      const res = await fetch(`/api/users/by-username/${username}`);
      if (!res.ok) throw new Error("User not found");
      return res.json();
    },
  });

  const { data: userMemories = [] } = useQuery<MemoryWithPermissions[]>({
    queryKey: ["/api/memories/user", profileUser?.id, currentUser?.id],
    enabled: !!profileUser?.id,
    queryFn: async () => {
      const res = await fetch(`/api/memories/user/${profileUser!.id}`, { headers: currentUser?.id ? { Authorization: `Bearer ${currentUser.id}` } : {} });
      if (!res.ok) return [];
      return res.json();
    },
  });

  const { data: taggedMemories = [] } = useQuery<MemoryWithPermissions[]>({
    queryKey: ["/api/memories/tagged", profileUser?.id, currentUser?.id],
    enabled: !!profileUser?.id,
    queryFn: async () => {
      const res = await fetch(`/api/memories/tagged/${profileUser!.id}`, { headers: currentUser?.id ? { Authorization: `Bearer ${currentUser.id}` } : {} });
      if (!res.ok) return [];
      return res.json();
    },
  });

  const { data: schools = [] } = useQuery<School[]>({
    queryKey: ["/api/schools"],
  });

  const publicMemories = useMemo(
    () => userMemories.filter((m) => m.status === "approved"),
    [userMemories]
  );

  const getMemorySchoolName = (memory: Memory): string =>
    schools.find((school) => school.id === memory.schoolId)?.name || "Unknown school";

  const queryClient = useQueryClient();

  const canDeleteMemory = (memory: MemoryWithPermissions): boolean =>
    !!currentUser?.id && memory.canDelete === true;

  const handleDeleteMemory = async (memory: MemoryWithPermissions, collection: "posts" | "tagged") => {
    if (!canDeleteMemory(memory) || deletingMemoryId || !currentUser?.id) return;
    setDeletingMemoryId(memory.id);
    try {
      const response = await fetch("/api/memories/" + memory.id, {
        method: "DELETE",
        headers: { Authorization: "Bearer " + currentUser.id },
      });
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.message || "Failed to delete memory");
      }
      queryClient.setQueryData<MemoryWithPermissions[]>(["/api/memories/user", profileUser?.id, currentUser?.id], (memories) =>
        memories?.filter((item) => item.id !== memory.id),
      );
      queryClient.setQueryData<MemoryWithPermissions[]>(["/api/memories/tagged", profileUser?.id, currentUser?.id], (memories) =>
        memories?.filter((item) => item.id !== memory.id),
      );
      if (collection === "posts") setSelectedPostIndex(null);
      else setSelectedTaggedIndex(null);
    } catch (error) {
      console.error("Error deleting memory:", error);
      window.alert(error instanceof Error ? error.message : "Failed to delete memory");
    } finally {
      setDeletingMemoryId(null);
    }
  };

  const getInitials = (name: string) =>
    name.split(" ").map((n) => n[0]).join("").toUpperCase();

  const navigation = inDashboard ? null : (
    <div className="fixed top-0 left-0 right-0 bg-white/10 backdrop-blur-lg border-b border-white/20 shadow-2xl z-30">
      <div className="max-w-7xl mx-auto px-4 h-20 flex items-center justify-between">
        <button
          onClick={() => setLocation("/login")}
          className="flex items-center space-x-3 hover:opacity-80 transition-opacity"
          data-testid="link-logo-home"
        >
          <img src={logoImage} alt="Yearbuk Logo" className="h-12 w-auto" />
          <span className="text-2xl font-bold text-white">Yearbuk</span>
        </button>

        <div className="flex items-center space-x-4">
          <LoginDialog open={loginDialogOpen} onOpenChange={setLoginDialogOpen}>
            <Button
              variant="outline"
              className="bg-white/20 backdrop-blur-lg border border-white/30 text-white hover:bg-white/30"
              data-testid="button-home-login"
            >
              Login
            </Button>
          </LoginDialog>
          <Button
            onClick={() => setLocation("/signup")}
            className="bg-gradient-to-r from-blue-500 to-cyan-500 text-white shadow-lg hover:from-blue-600 hover:to-cyan-600 border-0"
            data-testid="button-home-signup"
          >
            Sign Up
          </Button>
        </div>
      </div>
    </div>
  );

  if (isLoading) {
    return (
      <div className="min-h-screen">
        {navigation}
        <div className="min-h-screen flex items-center justify-center pt-20">
        <div className="text-white/60">Loading profile...</div>
        </div>
      </div>
    );
  }

  if (isError || !profileUser) {
    return (
      <div className="min-h-screen">
        {navigation}
        <div className="min-h-screen flex flex-col items-center justify-center gap-4 pt-20">
        <p className="text-white/60">User not found</p>
        {onBack && (
          <Button variant="ghost" className="text-white/60" onClick={onBack}>
            <ArrowLeft className="h-4 w-4 mr-2" /> Back
          </Button>
        )}
        </div>
      </div>
    );
  }

  return (
    <div className={inDashboard ? "min-h-screen py-8" : "min-h-screen pt-24 pb-8"}>
      {navigation}
      <div className="w-full max-w-4xl mx-auto px-0 sm:px-4">
        {/* Header Section */}
        <div className="text-center mb-6 sm:mb-8 space-y-3 sm:space-y-4 [@media(orientation:landscape)_and_(min-width:1024px)]:mb-8 [@media(orientation:landscape)_and_(min-width:1024px)]:space-y-5">
          {/* Profile Picture */}
          <div className="flex justify-center">
            <Avatar className="h-20 w-20 sm:h-24 sm:w-24 [@media(orientation:landscape)_and_(min-width:1024px)]:h-36 [@media(orientation:landscape)_and_(min-width:1024px)]:w-36">
              <AvatarImage src={profileUser.profileImage || undefined} />
              <AvatarFallback className="text-xl sm:text-2xl bg-gradient-to-br from-blue-500 to-cyan-500 text-white [@media(orientation:landscape)_and_(min-width:1024px)]:text-4xl">
                {getInitials(profileUser.fullName || profileUser.username)}
              </AvatarFallback>
            </Avatar>
          </div>

          {/* Name & Username */}
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-white mb-1 [@media(orientation:landscape)_and_(min-width:1024px)]:text-4xl">{profileUser.fullName}</h1>
            <p className="text-base text-cyan-300 [@media(orientation:landscape)_and_(min-width:1024px)]:text-xl">@{profileUser.username}</p>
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
          {(["posts", "tagged"] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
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
              ) : (
                <div className="grid grid-cols-3 gap-[2px] sm:gap-1">
                  {publicMemories.map((memory, index) => (
                    <Card
                      key={memory.id}
                      className="rounded-none border-0 bg-transparent shadow-none overflow-hidden cursor-pointer"
                      onClick={() => setSelectedPostIndex(index)}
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
              )}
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
        onDelete={() => { if (selectedPostIndex !== null && publicMemories[selectedPostIndex]) setMemoryPendingDeletion({ memory: publicMemories[selectedPostIndex], collection: "posts" }); }}
        isDeleting={selectedPostIndex !== null && deletingMemoryId === publicMemories[selectedPostIndex]?.id}
        deleteTestId={selectedPostIndex !== null ? `button-delete-memory-${publicMemories[selectedPostIndex]?.id}` : undefined}
        previousTestId="button-prev-post-image"
        nextTestId="button-next-post-image"
      >
        <div
          className="h-[56dvh] sm:h-[68vh] w-full overflow-hidden bg-[#0b1d3a] flex items-center"
          style={{ touchAction: "pan-y" }}
          onTouchStart={handleMemoryTouchStart}
          onTouchEnd={(event) => handleMemoryTouchEnd(event, "posts")}
        >
          <div
            className="flex h-full w-full items-center transition-transform duration-300 ease-out"
            style={{ transform: `translateX(-${selectedPostIndex * 100}%)` }}
          >
            {publicMemories.map((memory) => (
              <div key={memory.id} className="flex h-full w-full flex-shrink-0 items-center justify-center">
                <img
                  src={memory.imageUrl || ""}
                  alt={memory.title}
                  className="max-h-full max-w-full h-auto w-auto object-contain select-none pointer-events-none"
                  draggable={false}
                />
              </div>
            ))}
          </div>
        </div>

      </MemoryImageDialog>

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
        onDelete={() => { if (selectedTaggedIndex !== null && taggedMemories[selectedTaggedIndex]) setMemoryPendingDeletion({ memory: taggedMemories[selectedTaggedIndex], collection: "tagged" }); }}
        isDeleting={selectedTaggedIndex !== null && deletingMemoryId === taggedMemories[selectedTaggedIndex]?.id}
        deleteTestId={selectedTaggedIndex !== null ? `button-delete-memory-tagged-${taggedMemories[selectedTaggedIndex]?.id}` : undefined}
        previousTestId="button-prev-tagged-image"
        nextTestId="button-next-tagged-image"
      >
        <div
          className="h-[56dvh] sm:h-[68vh] w-full overflow-hidden bg-[#0b1d3a] flex items-center"
          style={{ touchAction: "pan-y" }}
          onTouchStart={handleMemoryTouchStart}
          onTouchEnd={(event) => handleMemoryTouchEnd(event, "tagged")}
        >
          <div
            className="flex h-full w-full items-center transition-transform duration-300 ease-out"
            style={{ transform: `translateX(-${selectedTaggedIndex * 100}%)` }}
          >
            {taggedMemories.map((memory) => (
              <div key={memory.id} className="flex h-full w-full flex-shrink-0 items-center justify-center">
                <img
                  src={memory.imageUrl || ""}
                  alt={memory.title}
                  className="max-h-full max-w-full h-auto w-auto object-contain select-none pointer-events-none"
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
              className="mt-2 rounded-xl border border-white/15 bg-white/[0.05] text-white hover:bg-white/10 sm:mt-0"
              data-testid="button-cancel-delete-memory"
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="button-confirm-delete-memory"
              disabled={!!deletingMemoryId}
              onClick={() => {
                if (!memoryPendingDeletion) return;
                const pending = memoryPendingDeletion;
                setMemoryPendingDeletion(null);
                void handleDeleteMemory(pending.memory, pending.collection);
              }}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Delete memory
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
