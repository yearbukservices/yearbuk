import { useState, useEffect } from "react";
import { MapPin, CalendarDays, ChevronLeft, ChevronRight, X, User as UserIcon } from "lucide-react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import AdvancedSearch from "@/components/ui/advanced-search";
import type { School, User, Memory } from "@shared/schema";
import InstagramSchoolProfile from "../organizationprofile";
import PublicViewerProfile from "../public-viewer-profile";

const YEARBOOK_RETURN_CONTEXT_KEY = "yearbook-return-context";

function readSearchProgress(key?: string): Record<string, any> {
  if (!key) return {};
  try { return JSON.parse(localStorage.getItem(key) || "{}"); } catch { return {}; }
}


interface SearchPageProps {
  onRegisterReset?: (resetFn: () => void) => void;
  forceSchoolProfile?: string;
  forceViewerProfile?: string;
  initialProfileTab?: "memories" | "yearbooks" | "alumni";
  organizationMode?: boolean;
  persistenceKey?: string;
  isActive?: boolean;
}

export default function SearchPage({ onRegisterReset, forceSchoolProfile, forceViewerProfile, initialProfileTab = "memories", organizationMode = false, persistenceKey, isActive = true }: SearchPageProps = {}) {
  const [, setLocation] = useLocation();
  const [activeSearchView, setActiveSearchView] = useState<"results" | "school-profile" | "viewer-profile" | "organization-memories">(() => readSearchProgress(persistenceKey).activeSearchView || "results");
  const [selectedSchoolUsername, setSelectedSchoolUsername] = useState<string | null>(() => readSearchProgress(persistenceKey).selectedSchoolUsername || null);
  const [selectedViewerUsername, setSelectedViewerUsername] = useState<string | null>(() => readSearchProgress(persistenceKey).selectedViewerUsername || null);
  const [selectedOrganization, setSelectedOrganization] = useState<{ id: string; name: string; slug: string } | null>(() => readSearchProgress(persistenceKey).selectedOrganization || null);
  const [profileTab, setProfileTab] = useState<"memories" | "yearbooks" | "alumni">(() => readSearchProgress(persistenceKey).profileTab || initialProfileTab);
  const [user, setUser] = useState<User | null>(null);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [resetAlumniFilters, setResetAlumniFilters] = useState(() => readSearchProgress(persistenceKey).resetAlumniFilters || false);
  const [selectedOrganizationMemoryIndex, setSelectedOrganizationMemoryIndex] = useState<number | null>(() => readSearchProgress(persistenceKey).selectedOrganizationMemoryIndex ?? null);

  useEffect(() => {
    if (!persistenceKey || organizationMode) return;
    try {
      localStorage.setItem(persistenceKey, JSON.stringify({
        activeSearchView, selectedSchoolUsername, selectedViewerUsername,
        selectedOrganization, profileTab, resetAlumniFilters, selectedOrganizationMemoryIndex,
      }));
    } catch {}
  }, [persistenceKey, organizationMode, activeSearchView, selectedSchoolUsername, selectedViewerUsername, selectedOrganization, profileTab, resetAlumniFilters, selectedOrganizationMemoryIndex]);

  useEffect(() => {
    const userData = localStorage.getItem("user");
    if (userData) {
      setUser(JSON.parse(userData));
    }
  }, []);

  // Restore the school profile and tab after returning from the yearbook viewer.
  useEffect(() => {
    if (organizationMode) {
      sessionStorage.removeItem(YEARBOOK_RETURN_CONTEXT_KEY);
      setActiveSearchView("results");
      setSelectedSchoolUsername(null);
      setSelectedOrganization(null);
      return;
    }
    const savedContext = sessionStorage.getItem(YEARBOOK_RETURN_CONTEXT_KEY);
    if (!savedContext) return;

    sessionStorage.removeItem(YEARBOOK_RETURN_CONTEXT_KEY);

    try {
      const context = JSON.parse(savedContext);
      if (context?.schoolUsername && context?.profileTab === "yearbooks") {
        setSelectedSchoolUsername(context.schoolUsername);
        setSelectedViewerUsername(null);
        setProfileTab("yearbooks");
        setActiveSearchView("school-profile");
      }
    } catch {
      // Ignore malformed return context and show the normal search results.
    }
  }, [organizationMode]);

  // Handle forceSchoolProfile prop
  useEffect(() => {
    if (forceSchoolProfile && !organizationMode) {
      setSelectedSchoolUsername(forceSchoolProfile);
      setSelectedViewerUsername(null);
      setActiveSearchView("school-profile");
      setProfileTab(initialProfileTab);
    }
  }, [forceSchoolProfile, initialProfileTab, organizationMode]);

  // Handle forceViewerProfile prop
  useEffect(() => {
    if (forceViewerProfile) {
      setSelectedViewerUsername(forceViewerProfile);
      setSelectedSchoolUsername(null);
      setActiveSearchView("viewer-profile");
    }
  }, [forceViewerProfile]);

  // Register reset function with parent
  useEffect(() => {
    if (onRegisterReset) {
      onRegisterReset(() => {
        if (activeSearchView === "organization-memories") {
          handleBackToSearch();
        } else if (activeSearchView === "school-profile") {
          setResetAlumniFilters(true);
          setTimeout(() => setResetAlumniFilters(false), 100);
          handleBackToSearch();
        } else if (activeSearchView === "viewer-profile") {
          handleBackToSearch();
        }
      });
    }
  }, [onRegisterReset, activeSearchView]);

  const { data: schools = [] } = useQuery<School[]>({
    queryKey: ["/api/schools"],
    enabled: !!user && !organizationMode && isActive,
  });


  const { data: selectedOrganizationProfile } = useQuery<{
    id: string; slug: string; organizationType: string; name: string;
    description: string | null; website: string | null; country: string;
    state: string | null; city: string; address: string | null;
    yearFounded: number | null; logo: string | null; coverPhoto: string | null;
  }>({
    queryKey: ["/api/organizations/by-slug", selectedOrganization?.slug],
    enabled: organizationMode && !!selectedOrganization?.slug,
    queryFn: async () => {
      const response = await fetch(`/api/organizations/by-slug/${encodeURIComponent(selectedOrganization!.slug)}`);
      if (!response.ok) throw new Error("Could not load organization profile");
      return response.json();
    },
  });

  const { data: organizationMemories = [], isLoading: organizationMemoriesLoading } = useQuery<Memory[]>({
    queryKey: ["/api/organizations", selectedOrganization?.id, "memories"],
    enabled: organizationMode && !!selectedOrganization?.id,
    queryFn: async () => {
      const response = await fetch(`/api/organizations/${selectedOrganization!.id}/memories`, { headers: { Authorization: `Bearer ${user?.id || ""}` } });
      if (!response.ok) throw new Error("Could not load organization memories");
      return response.json();
    },
  });

  // Handle school selection from search results — stay in search tab, no navigation
  const handleOrganizationSelect = (organization: { id: string; slug: string; name: string }) => {
    setSelectedOrganization(organization);
    setSelectedSchoolUsername(null);
    setSelectedViewerUsername(null);
    setActiveSearchView("organization-memories");
  };

  const handleSchoolSelect = (schoolUsername: string) => {
    setSelectedSchoolUsername(schoolUsername);
    setSelectedViewerUsername(null);
    setActiveSearchView("school-profile");
  };

  // Handle viewer/user selection from search results — stay in search tab, no navigation
  const handleUserSelect = (username: string) => {
    setSelectedViewerUsername(username);
    setSelectedSchoolUsername(null);
    setActiveSearchView("viewer-profile");
  };

  // Handle back to search results
  const handleBackToSearch = () => {
    setActiveSearchView("results");
    setSelectedSchoolUsername(null);
    setSelectedViewerUsername(null);
    setSelectedOrganization(null);
  };

  const renderSearchResults = () => (
    <div className="space-y-8 transition-opacity duration-300 ease-in-out">
      <Card className="bg-slate-950/40 border border-white/15 rounded-xl shadow-none">
        <CardContent className="p-8">
          <div className="space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-white mb-2">Search</h2>
              <p className="text-blue-200">{organizationMode ? "Find organizations and people across Yearbuk." : "Find schools, alumni, and viewers across Yearbuk"}</p>
            </div>
            
            <AdvancedSearch
              persistenceKey={persistenceKey ? `${persistenceKey}:advanced` : undefined}
              schools={schools}
              isAuthenticated={!!user}
              onSchoolClick={handleSchoolSelect}
              onUserClick={handleUserSelect}
              organizationMode={organizationMode}
              onOrganizationClick={handleOrganizationSelect}
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );

  const renderSchoolProfile = () => {
    if (!selectedSchoolUsername || organizationMode) return null;
    return (
      <InstagramSchoolProfile
        key={selectedSchoolUsername}
        schoolUsername={selectedSchoolUsername}
        persistenceKey={persistenceKey ? `${persistenceKey}:school:${selectedSchoolUsername}` : undefined}
        initialTab={profileTab}
        onBack={handleBackToSearch}
        showBackButton={true}
        resetAlumniFilters={resetAlumniFilters}
        onYearbookOpen={() => {
          sessionStorage.setItem(YEARBOOK_RETURN_CONTEXT_KEY, JSON.stringify({
            schoolUsername: selectedSchoolUsername,
            profileTab: "yearbooks",
          }));
        }}
      />
    );
  };

  const renderViewerProfile = () => {
    if (!selectedViewerUsername) return null;
    return (
      <PublicViewerProfile
        key={selectedViewerUsername}
        persistenceKey={persistenceKey ? `${persistenceKey}:viewer:${selectedViewerUsername}` : undefined}
        username={selectedViewerUsername}
        onBack={handleBackToSearch}
        inDashboard={true}
      />
    );
  };

  const renderOrganizationMemories = () => {
    const organizationProfile = selectedOrganizationProfile;
    const place = [organizationProfile?.city, organizationProfile?.state, organizationProfile?.country].filter(Boolean).join(", ");
    return (
      <div className="max-w-5xl mx-auto px-4 mt-6 md:mt-8 relative z-10 text-white">
        <div className="flex flex-col md:flex-row gap-4 md:gap-6">
          <div className="relative group">
            <span className="flex shrink-0 overflow-hidden rounded-full h-32 w-32 md:h-40 md:w-40 relative z-10 border border-white/20 bg-white/10 items-center justify-center">
              {organizationProfile?.logo ? <img src={organizationProfile.logo.startsWith("http") || organizationProfile.logo.startsWith("/") ? organizationProfile.logo : `/${organizationProfile.logo}`} alt={selectedOrganization?.name || "Organization"} className="h-full w-full object-cover" /> : <span className="text-3xl md:text-4xl font-semibold">{(selectedOrganization?.name || "O").charAt(0).toUpperCase()}</span>}
            </span>
          </div>
          <div className="flex-1 rounded-lg p-4 md:p-6 space-y-4 relative z-10 bg-white/10 backdrop-blur-lg border border-white/20 shadow-2xl">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div><h1 className="text-2xl md:text-3xl font-bold text-white">{organizationProfile?.name || selectedOrganization?.name}</h1></div>
              <Button variant="outline" size="sm" onClick={handleBackToSearch} className="border-white/20 bg-white/5 text-white hover:bg-white/10">Back to Search</Button>
            </div>
            <div className="flex gap-6">
              <div className="text-center"><div className="text-xl md:text-2xl font-bold text-white">{organizationMemories.length}</div><div className="text-sm text-white">Memories</div></div>
            </div>
            <div className="flex flex-wrap gap-4 text-sm text-white">
              {place && <div className="flex items-center gap-1"><MapPin className="h-4 w-4 text-white" /><span>{place}</span></div>}
              {organizationProfile?.yearFounded && <div className="flex items-center gap-1"><CalendarDays className="h-4 w-4 text-white" /><span>Founded {organizationProfile.yearFounded}</span></div>}
            </div>
          </div>
        </div>
        <div className="mt-6">
          {organizationMemoriesLoading ? <p className="py-10 text-center text-sm text-slate-300">Loading memories…</p> : organizationMemories.length === 0 ? <p className="py-10 text-center text-sm text-slate-300">No public memories have been shared by this organization yet.</p> : (
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-4">
              {organizationMemories.map((memory, index) => <button type="button" key={memory.id} className="aspect-square overflow-hidden rounded-md bg-white/5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400" onClick={() => setSelectedOrganizationMemoryIndex(index)} aria-label={`Open memory: ${memory.title}`} data-testid={`organization-memory-${index}`}>{memory.imageUrl && <img src={memory.imageUrl} alt={memory.title} className="h-full w-full object-cover transition-transform duration-200 hover:scale-105" />}</button>)}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {activeSearchView === "results" && renderSearchResults()}
      {activeSearchView === "school-profile" && renderSchoolProfile()}
      {activeSearchView === "viewer-profile" && renderViewerProfile()}
      {activeSearchView === "organization-memories" && renderOrganizationMemories()}

      <Dialog open={selectedOrganizationMemoryIndex !== null} onOpenChange={(open) => { if (!open) setSelectedOrganizationMemoryIndex(null); }}>
        <DialogContent className="max-w-4xl p-0 bg-white/10 backdrop-blur-lg border border-white/20 shadow-2xl">
          {selectedOrganizationMemoryIndex !== null && organizationMemories[selectedOrganizationMemoryIndex] && (() => {
            const memory = organizationMemories[selectedOrganizationMemoryIndex];
            return (
              <div className="relative">
                <Button variant="ghost" size="icon" className="absolute top-2 right-2 z-10 text-white hover:bg-white/20" onClick={() => setSelectedOrganizationMemoryIndex(null)} data-testid="button-close-organization-memory">
                  <X className="h-4 w-4" />
                </Button>
                {selectedOrganizationMemoryIndex > 0 && (
                  <Button variant="ghost" size="icon" className="absolute left-2 top-1/2 -translate-y-1/2 z-10 text-white hover:bg-white/20" onClick={() => setSelectedOrganizationMemoryIndex(index => index === null ? null : index - 1)} data-testid="button-prev-organization-memory">
                    <ChevronLeft className="h-6 w-6" />
                  </Button>
                )}
                {selectedOrganizationMemoryIndex < organizationMemories.length - 1 && (
                  <Button variant="ghost" size="icon" className="absolute right-2 top-1/2 -translate-y-1/2 z-10 text-white hover:bg-white/20" onClick={() => setSelectedOrganizationMemoryIndex(index => index === null ? null : index + 1)} data-testid="button-next-organization-memory">
                    <ChevronRight className="h-6 w-6" />
                  </Button>
                )}
                <div className="overflow-hidden relative select-none">
                  <img src={memory.imageUrl || ""} alt={memory.title} className="w-full h-auto max-h-[80vh] object-contain select-none" draggable={false} />
                </div>
                <div className="p-5 bg-gradient-to-t from-black/50 to-transparent border-t border-white/10">
                  <h3 className="font-bold text-xl text-white leading-tight tracking-tight">{memory.title}</h3>
                  {memory.description && <p className="text-sm text-white/70 mt-2 leading-relaxed">{memory.description}</p>}
                  <div className="h-px bg-white/10 my-3" />
                  <div className="flex flex-wrap items-center gap-3">
                    {memory.eventDate && <div className="flex items-center gap-1.5 text-white/60 text-xs"><CalendarDays className="h-3.5 w-3.5 text-blue-400 flex-shrink-0" /><span>{memory.eventDate}</span></div>}
                    {memory.category && <span className="px-2.5 py-0.5 rounded-full bg-purple-500/25 border border-purple-400/30 text-purple-200 text-xs font-medium capitalize">{memory.category.replace(/_/g, " ")}</span>}
                    {memory.uploadedBy && <div className="flex items-center gap-1.5"><UserIcon className="h-3.5 w-3.5 text-green-400 flex-shrink-0" /><span className="text-xs text-white/50">Uploaded by:</span><span className="text-xs font-semibold text-white/90">{memory.uploadedBy}</span></div>}
                  </div>
                </div>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Login/Signup Modal for Interactive Actions */}
      <Dialog open={showLoginModal} onOpenChange={setShowLoginModal}>
        <DialogContent data-testid="dialog-login-prompt">
          <DialogHeader>
            <DialogTitle>Please log in or sign up</DialogTitle>
            <DialogDescription>
              Please log in or sign up to access this feature.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 mt-4">
            <Button
              onClick={() => setLocation('/login')}
              className="w-full"
              data-testid="button-modal-login"
            >
              Login
            </Button>
            <Button
              onClick={() => setLocation('/signup')}
              variant="outline"
              className="w-full"
              data-testid="button-modal-signup"
            >
              Sign Up
            </Button>
            <p className="text-sm text-muted-foreground text-center mt-2">
              Creating an account takes less than a minute.
            </p>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
