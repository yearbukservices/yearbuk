import { useState, useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { DashboardLayout } from "@/components/DashboardLayout";
import SearchPage from "@/pages/dashboard/search-page";
import LibraryPage from "@/pages/dashboard/library";
import ProfilePage from "@/pages/dashboard/profile";
import MemoryUploadPage from "@/pages/dashboard/memory-upload";
import SchoolDashboardHome from "@/pages/school-dashboard-tabs/home";
import SchoolYearbooks from "@/pages/school-dashboard-tabs/yearbooks";
import SchoolMemories from "@/pages/school-dashboard-tabs/memories";
import SchoolOrders from "@/pages/school-dashboard-tabs/orders";
import SchoolSettingsTab from "@/pages/school-dashboard-tabs/settings";
import SchoolAffiliations from "@/pages/school-dashboard-tabs/affiliations";
import InstagramSchoolProfile from "@/pages/organizationprofile";
import { useQuery } from "@tanstack/react-query";
import LoadingSplash from "@/components/LoadingSplash";
import SchoolsAndCommunitiesPage from "@/pages/schools-and-communities";

function readViewerActiveTab(): string | null {
  try { const storedUser = JSON.parse(localStorage.getItem("user") || "{}"); return storedUser.id ? localStorage.getItem(`yearbuk:viewer:${storedUser.id}:active-tab`) : null; } catch { return null; }
}
function viewerProgressKey(userId: string | undefined, section: string): string | undefined { return userId ? `yearbuk:viewer:${userId}:${section}` : undefined; }
const VIEWER_TAB_PATHS: Record<string, string> = { library: "/library", search: "/search", "interactive-yearbooks": "/interactive-yearbooks", profile: "/profile" };

interface UnifiedDashboardProps {
  forceSchoolProfile?: string;
  forceViewerProfile?: string;
  initialTab?: "memories" | "yearbooks" | "alumni";
}

export default function UnifiedDashboard({ forceSchoolProfile, forceViewerProfile, initialTab = "memories" }: UnifiedDashboardProps = {}) {
  const [location, setLocation] = useLocation();
  const { user } = useAuth();
  const [selectedOrganizationId, setSelectedOrganizationId] = useState(() => localStorage.getItem("activeOrganizationId") || "");
  const [showMemoryUploadDialog, setShowMemoryUploadDialog] = useState(false);
  const { data: organizationDashboardData, isLoading: organizationDashboardLoading } = useQuery<{ contexts: Array<{ organizationId: string; organizationName: string; organizationType: string; role: string; schoolId: string; schoolName: string }> }>({
    // Organisation membership is account-specific. Never reuse the previous
    // signed-in account's organisation context after an account switch.
    queryKey: ["/api/me/organization-dashboard-context", user?.id],
    enabled: !!user && user.userType !== "super_admin",
    queryFn: async () => {
      if (!user?.id) return { contexts: [] };
      const headers: Record<string, string> = { Authorization: `Bearer ${user.id}` };
      if (user.authVersion !== undefined) headers["X-Auth-Version"] = String(user.authVersion);
      const response = await fetch("/api/me/organization-dashboard-context", {
        credentials: "include",
        headers,
      });
      if (!response.ok) throw new Error("Could not load organisation dashboard context");
      return response.json();
    },
  });
  const { data: schoolAffiliationContext } = useQuery<{ organizationId: string; schoolId: string; schoolName: string }>({
    queryKey: ["/api/me/school-affiliation-context"],
    enabled: !!user && user.userType === "school" && !!user.schoolId,
    queryFn: async () => {
      const response = await fetch("/api/me/school-affiliation-context", {
        headers: { Authorization: `Bearer ${user?.id || ""}` },
      });
      if (!response.ok) throw new Error("Could not resolve school affiliation workspace");
      return response.json();
    },
    retry: 1,
  });
  const organizationContexts = organizationDashboardData?.contexts || [];
  const selectedOrganizationContext = organizationContexts.find((context) => context.organizationId === selectedOrganizationId) || organizationContexts[0];
  const isOrganizationManager = organizationContexts.length > 0;
  // Every school account uses the organization dashboard navigation; viewer accounts
  // with an active organization-management membership use it as well.
  const organizationMode = user?.userType === "school" || isOrganizationManager;
  useEffect(() => {
    if (organizationMode && (location === "/" || location === "/home")) setLocation("/search", { replace: true });
  }, [organizationMode, location, setLocation]);
  useEffect(() => {
    if (selectedOrganizationContext && selectedOrganizationContext.organizationId !== selectedOrganizationId) {
      setSelectedOrganizationId(selectedOrganizationContext.organizationId);
      localStorage.setItem("activeOrganizationId", selectedOrganizationContext.organizationId);
    }
  }, [selectedOrganizationContext?.organizationId, selectedOrganizationId]);
  const [activeTab, setActiveTab] = useState(() => {
    const pathname = location.split("?")[0];
    if (pathname === "/" || pathname === "/home") return organizationMode ? "search" : user?.userType === "school" ? "home" : (readViewerActiveTab() || "search");
    if (pathname === "/memory-upload") return organizationMode ? "search" : user?.userType === "school" ? "home" : (readViewerActiveTab() || "search");
    if (pathname === "/search") return "search";
    if (pathname === "/library") return "library";
    if (pathname === "/profile" || pathname === "/school-profile") return "profile";
    if (pathname === "/interactive-yearbooks") return "interactive-yearbooks";
    if (pathname === "/alumni-students") return "alumni-students";
    if (pathname === "/yearbooks") return "yearbooks";
    if (pathname === "/memories") return "memories";
    if (pathname === "/alumni") return "alumni";
    if (pathname === "/orders") return "orders";
    if (pathname === "/org-settings" || pathname === "/settings" || pathname === "/school-settings" || pathname === "/viewer-settings") return "settings";
    return "home";
  });
  const [searchResetKey, setSearchResetKey] = useState(0);
  const searchTabRef = useRef<(() => void) | null>(null);
  const [forcedProfile, setForcedProfile] = useState<string | undefined>(forceSchoolProfile);
  const [forcedViewerProfile, setForcedViewerProfile] = useState<string | undefined>(forceViewerProfile);
  const [profileTab, setProfileTab] = useState<"memories" | "yearbooks" | "alumni">(initialTab);
  const searchProgressKey = viewerProgressKey(user?.id, "search");
  const libraryProgressKey = viewerProgressKey(user?.id, "library");
  const profileProgressKey = viewerProgressKey(user?.id, "profile");
  const organizationsProgressKey = viewerProgressKey(user?.id, "organizations");
  const activeTabStorageKey = viewerProgressKey(user?.id, "active-tab");
  const [schoolAffiliationsSection, setSchoolAffiliationsSection] = useState<"alumni" | "student">(
    () => location.split("?")[0] === "/interactive-yearbooks" ? "student" : "alumni"
  );

  const userType = user?.userType === "school" || isOrganizationManager ? "school" : "viewer";
  const dashboardUser = userType === "school" && user
    ? ({
        ...user,
        ...(selectedOrganizationContext ? {
          ...(user.userType !== "school" ? { userType: "school" } : {}),
          schoolId: selectedOrganizationContext.schoolId || user.schoolId,
          activeOrganizationId: selectedOrganizationContext.organizationId,
          activeOrganizationName: selectedOrganizationContext.organizationName,
          organizationRole: selectedOrganizationContext.role,
        } : {}),
      } as any)
    : user;

  // If forceSchoolProfile is provided, switch to search tab and load school profile
  useEffect(() => {
    if (forceSchoolProfile) {
      setActiveTab("search");
      setForcedProfile(forceSchoolProfile);
      setForcedViewerProfile(undefined);
      setProfileTab(initialTab);
    }
  }, [forceSchoolProfile, initialTab]);

  // If forceViewerProfile is provided, switch to search tab and load viewer profile
  useEffect(() => {
    if (forceViewerProfile) {
      setActiveTab("search");
      setForcedViewerProfile(forceViewerProfile);
      setForcedProfile(undefined);
    }
  }, [forceViewerProfile]);

  // Determine which tab to show based on URL
  useEffect(() => {
    const pathname = location.split("?")[0];
    if (pathname === "/") {
      if (organizationMode) setActiveTab("search");
      else if (userType === "viewer") {
        const savedTab = readViewerActiveTab() || "search";
        setActiveTab(savedTab);
        setLocation(VIEWER_TAB_PATHS[savedTab] || "/search", { replace: true });
      } else setActiveTab("home");
    }
    else if (pathname === "/search") {
      setActiveTab("search");

      // A targeted search URL opens the requested school profile and tab.
      const params = new URLSearchParams(window.location.search);
      const schoolUsername = params.get("school");
      const requestedTab = params.get("tab");
      if (schoolUsername) {
        setForcedProfile(schoolUsername);
        setForcedViewerProfile(undefined);
        if (requestedTab === "memories" || requestedTab === "yearbooks" || requestedTab === "alumni") {
          setProfileTab(requestedTab);
        }
      }
    }
    else if (pathname === "/library") setActiveTab("library");
    else if (pathname === "/profile") setActiveTab("profile");
    else if (pathname === "/memory-upload" && userType === "viewer") {
      setShowMemoryUploadDialog(true);
      const savedTab = readViewerActiveTab() || "search";
      setActiveTab(savedTab);
      setLocation(VIEWER_TAB_PATHS[savedTab] || "/search", { replace: true });
    }
    else if (pathname === "/interactive-yearbooks") {
      setActiveTab(userType === "school" ? "alumni-students" : "interactive-yearbooks");
      if (userType === "school") setSchoolAffiliationsSection("student");
    }
    else if (pathname === "/alumni-students") setActiveTab("alumni-students");
    else if (pathname === "/yearbooks") setActiveTab("yearbooks");
    else if (pathname === "/memories") setActiveTab("memories");
    else if (pathname === "/alumni") {
      setActiveTab("alumni-students");
      setSchoolAffiliationsSection("alumni");
    }
    else if (pathname === "/orders") setActiveTab("orders");
    else if (pathname === "/org-settings" || pathname === "/settings" || pathname === "/school-settings" || pathname === "/viewer-settings") setActiveTab("settings");
    else if (pathname === "/school-profile") setActiveTab("profile");
    else if (pathname.startsWith("/") && pathname !== "/") {
      const username = pathname.substring(1);
      if (!username.includes("/")) {
        setActiveTab("search");
      }
    }
  }, [location, userType, organizationMode, setLocation]);

  useEffect(() => {
    if (userType !== "viewer" || !activeTabStorageKey) return;
    try { localStorage.setItem(activeTabStorageKey, activeTab); } catch {}
  }, [userType, activeTabStorageKey, activeTab]);

  useEffect(() => {
    if (userType !== "viewer" || !user?.id) return;
    const positionsKey = viewerProgressKey(user.id, "scroll-positions")!;
    let positions: Record<string, number> = {};
    try { positions = JSON.parse(localStorage.getItem(positionsKey) || "{}"); } catch {}
    const savedScrollY = positions[activeTab] || 0;
    const restoreFrame = window.requestAnimationFrame(() => window.scrollTo(0, savedScrollY));
    // Dashboard data loads asynchronously; repeat restoration after the tab content has rendered.
    const restoreAfterRender = window.setTimeout(() => window.scrollTo(0, savedScrollY), 250);
    const restoreAfterData = window.setTimeout(() => window.scrollTo(0, savedScrollY), 900);
    const saveScroll = () => { try { const current = JSON.parse(localStorage.getItem(positionsKey) || "{}"); current[activeTab] = window.scrollY; localStorage.setItem(positionsKey, JSON.stringify(current)); } catch {} };
    window.addEventListener("scroll", saveScroll, { passive: true });
    return () => { window.cancelAnimationFrame(restoreFrame); window.clearTimeout(restoreAfterRender); window.clearTimeout(restoreAfterData); window.removeEventListener("scroll", saveScroll); };
  }, [userType, user?.id, activeTab]);

  const handleSearchTabReset = (resetFn: () => void) => {
    searchTabRef.current = resetFn;
  };

  const schoolLookupId = dashboardUser?.schoolId || dashboardUser?.id;
  const {
    data: schoolData,
    isLoading: schoolDataLoading,
    isError: schoolDataError,
  } = useQuery<{ id: string; username: string; name?: string; logo?: string | null }>({
    queryKey: ["/api/schools", schoolLookupId],
    enabled: !!schoolLookupId && userType === "school" && (activeTab === "profile" || activeTab === "alumni" || activeTab === "alumni-students"),
  });

  const renderSchoolContent = () => {
    switch (activeTab) {
      case "home":
        return <SchoolDashboardHome user={dashboardUser} />;
      case "yearbooks":
        return <SchoolYearbooks schoolId={dashboardUser?.schoolId} />;
      case "memories":
        return <SchoolMemories schoolId={dashboardUser?.schoolId} />;
      case "alumni":
      case "alumni-students":
        return (
          <div className="space-y-6">
            <div>
              <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">Alumni / Members</h1>
              
            </div>
            <SchoolAffiliations
              key={schoolAffiliationsSection}
              organizationId={dashboardUser?.activeOrganizationId || selectedOrganizationContext?.organizationId || schoolAffiliationContext?.organizationId}
              initialSection={schoolAffiliationsSection}
              schoolName={schoolData?.name}
              schoolLogo={schoolData?.logo}
              foundingYear={schoolData?.yearFounded}
            />
          </div>
        );
      case "orders":
        if (dashboardUser?.organizationRole === "yearbook_manager") {
          return (
            <div className="mx-auto max-w-2xl rounded-xl border border-white/20 bg-white/10 p-6 text-white">
              <h2 className="text-xl font-semibold">Restricted organization finances</h2>
              <p className="mt-2 text-white/75">Only organization owners and admins can view financial and sales information.</p>
            </div>
          );
        }
        return <SchoolOrders user={dashboardUser} />;
      case "settings":
        return <SchoolSettingsTab user={dashboardUser} />;
      case "profile":
        if (schoolDataLoading) return <LoadingSplash />;
        if (schoolDataError || !schoolData?.username) {
          return (
            <div className="min-h-[50vh] flex items-center justify-center px-4">
              <div className="max-w-md rounded-2xl border border-white/20 bg-white/10 p-8 text-center text-white shadow-xl">
                <h2 className="text-xl font-semibold">School profile unavailable</h2>
                <p className="mt-2 text-blue-100">
                  We couldn&apos;t load your school profile right now. Please refresh and try again.
                </p>
              </div>
            </div>
          );
        }
        return (
          <InstagramSchoolProfile
            schoolUsername={schoolData.username}
            initialTab="memories"
            inDashboard={true}
          />
        );
      default:
        return <SchoolDashboardHome user={dashboardUser} />;
    }
  };

  return (
    <DashboardLayout
      userType={userType}
      organizationMode={organizationMode}
      userOverride={dashboardUser as any}
      onMemoryUploadClick={() => setShowMemoryUploadDialog(true)}
      onSearchTabClick={() => {
        // DashboardLayout only fires this when already on /search,
        // so this is always a "reset" action — fully remount SearchPage
        setForcedProfile(undefined);
        setForcedViewerProfile(undefined);
        if (searchProgressKey) {
          try {
            const savedSearch = JSON.parse(localStorage.getItem(searchProgressKey) || "{}");
            if (savedSearch.selectedSchoolUsername) localStorage.removeItem(`${searchProgressKey}:school:${savedSearch.selectedSchoolUsername}`);
            if (savedSearch.selectedViewerUsername) localStorage.removeItem(`${searchProgressKey}:viewer:${savedSearch.selectedViewerUsername}`);
          } catch {}
          localStorage.removeItem(searchProgressKey);
          localStorage.removeItem(`${searchProgressKey}:advanced`);
        }
        sessionStorage.removeItem("yearbook-return-context");
        setSearchResetKey(k => k + 1);
        setLocation("/search", { replace: true });
      }}
    >
      {isOrganizationManager && organizationContexts.length > 1 && (
        <div className="mx-auto mb-4 max-w-5xl px-4">
          <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200">Managing organization</label>
          <select
            value={selectedOrganizationContext?.organizationId || ""}
            onChange={(event) => {
              setSelectedOrganizationId(event.target.value);
              localStorage.setItem("activeOrganizationId", event.target.value);
            }}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          >
            {organizationContexts.map((context) => (
              <option key={context.organizationId} value={context.organizationId}>
                {context.organizationName} · {context.role}
              </option>
            ))}
          </select>
        </div>
      )}
      {organizationDashboardLoading && user && user.userType !== "super_admin" ? (
        <LoadingSplash />
      ) : organizationMode && activeTab === "search" ? (
        <SearchPage key={searchResetKey} organizationMode isActive={activeTab === "search"} onRegisterReset={handleSearchTabReset} forceViewerProfile={forcedViewerProfile} />
      ) : userType === "school" ? (
        renderSchoolContent()
      ) : (
        <>
          {/* Viewer tabs stay mounted while hidden so navigation never destroys their in-memory progress. */}
          <div style={{ display: activeTab === "search" ? "block" : "none" }}>
            <SearchPage key={searchResetKey} persistenceKey={searchProgressKey} isActive={activeTab === "search"} onRegisterReset={handleSearchTabReset} forceSchoolProfile={forcedProfile} forceViewerProfile={forcedViewerProfile} initialProfileTab={profileTab} />
          </div>
          <div style={{ display: activeTab === "library" ? "block" : "none" }}>
            <LibraryPage persistenceKey={libraryProgressKey} isActive={activeTab === "library"} />
          </div>
          <div style={{ display: activeTab === "profile" ? "block" : "none" }}>
            <ProfilePage persistenceKey={profileProgressKey} isActive={activeTab === "profile"} />
          </div>
          <div style={{ display: activeTab === "interactive-yearbooks" ? "block" : "none" }}>
            <SchoolsAndCommunitiesPage persistenceKey={organizationsProgressKey} isActive={activeTab === "interactive-yearbooks"} />
          </div>
        </>
      )}
      {userType === "viewer" && showMemoryUploadDialog && <MemoryUploadPage onClose={() => setShowMemoryUploadDialog(false)} />}
    </DashboardLayout>
  );
}
