import { useState, useEffect } from "react";
import { MapPin, CalendarDays } from "lucide-react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import AdvancedSearch from "@/components/ui/advanced-search";
import type { School, User, Memory } from "@shared/schema";
import InstagramSchoolProfile from "../instagram-school-profile";
import PublicViewerProfile from "../public-viewer-profile";

const YEARBOOK_RETURN_CONTEXT_KEY = "yearbook-return-context";


interface SearchPageProps {
  onRegisterReset?: (resetFn: () => void) => void;
  forceSchoolProfile?: string;
  forceViewerProfile?: string;
  initialProfileTab?: "memories" | "yearbooks" | "alumni";
  organizationMode?: boolean;
}

export default function SearchPage({ onRegisterReset, forceSchoolProfile, forceViewerProfile, initialProfileTab = "memories", organizationMode = false }: SearchPageProps = {}) {
  const [, setLocation] = useLocation();
  const [activeSearchView, setActiveSearchView] = useState<"results" | "school-profile" | "viewer-profile" | "organization-memories">("results");
  const [selectedSchoolUsername, setSelectedSchoolUsername] = useState<string | null>(null);
  const [selectedViewerUsername, setSelectedViewerUsername] = useState<string | null>(null);
  const [selectedOrganization, setSelectedOrganization] = useState<{ id: string; name: string; slug: string } | null>(null);
  const [profileTab, setProfileTab] = useState<"memories" | "yearbooks" | "alumni">(initialProfileTab);
  const [user, setUser] = useState<User | null>(null);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [resetAlumniFilters, setResetAlumniFilters] = useState(false);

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
    enabled: !!user && !organizationMode,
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
      <Card className="bg-white/10 backdrop-blur-lg border border-white/20 shadow-2xl">
        <CardContent className="p-8">
          <div className="space-y-6">
            <div>
              <h2 className="text-2xl font-bold text-white mb-2">Search</h2>
              <p className="text-blue-200">{organizationMode ? "Find organizations and people across Yearbuk." : "Find schools, alumni, and viewers across Yearbuk"}</p>
            </div>
            
            <AdvancedSearch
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
        schoolUsername={selectedSchoolUsername}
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
              {organizationMemories.map((memory, index) => <div key={memory.id} className="aspect-square overflow-hidden rounded-md bg-white/5" data-testid={`organization-memory-${index}`}>{memory.imageUrl && <img src={memory.imageUrl} alt={memory.title} className="h-full w-full object-cover" />}</div>)}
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
