import { useState, useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { DashboardLayout } from "@/components/DashboardLayout";
import DashboardHome from "@/pages/dashboard/home";
import SearchPage from "@/pages/dashboard/search-page";
import LibraryPage from "@/pages/dashboard/library";
import ProfilePage from "@/pages/dashboard/profile";
import MemoryUploadPage from "@/pages/dashboard/memory-upload";
import SchoolDashboardHome from "@/pages/school-dashboard-tabs/home";
import SchoolYearbooks from "@/pages/school-dashboard-tabs/yearbooks";
import SchoolMemories from "@/pages/school-dashboard-tabs/memories";
import SchoolOrders from "@/pages/school-dashboard-tabs/orders";
import SchoolSettingsTab from "@/pages/school-dashboard-tabs/settings";
import SchoolAlumni from "@/pages/school-dashboard-tabs/alumni";
import InstagramSchoolProfile from "@/pages/instagram-school-profile";
import { useQuery } from "@tanstack/react-query";
import LoadingSplash from "@/components/LoadingSplash";

interface UnifiedDashboardProps {
  forceSchoolProfile?: string;
  forceViewerProfile?: string;
  initialTab?: "memories" | "yearbooks" | "alumni";
}

export default function UnifiedDashboard({ forceSchoolProfile, forceViewerProfile, initialTab = "memories" }: UnifiedDashboardProps = {}) {
  const [location, setLocation] = useLocation();
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState(() => {
    const pathname = location.split("?")[0];
    if (pathname === "/" || pathname === "/home") return "home";
    if (pathname === "/search") return "search";
    if (pathname === "/library") return "library";
    if (pathname === "/profile" || pathname === "/school-profile") return "profile";
    if (pathname === "/memory-upload") return "memory-upload";
    if (pathname === "/yearbooks") return "yearbooks";
    if (pathname === "/memories") return "memories";
    if (pathname === "/alumni") return "alumni";
    if (pathname === "/orders") return "orders";
    if (pathname === "/settings") return "settings";
    return "home";
  });
  const [searchResetKey, setSearchResetKey] = useState(0);
  const searchTabRef = useRef<(() => void) | null>(null);
  const [forcedProfile, setForcedProfile] = useState<string | undefined>(forceSchoolProfile);
  const [forcedViewerProfile, setForcedViewerProfile] = useState<string | undefined>(forceViewerProfile);
  const [profileTab, setProfileTab] = useState<"memories" | "yearbooks" | "alumni">(initialTab);

  const userType = user?.userType === "school" ? "school" : "viewer";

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
    if (pathname === "/") setActiveTab("home");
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
    else if (pathname === "/memory-upload") setActiveTab("memory-upload");
    else if (pathname === "/yearbooks") setActiveTab("yearbooks");
    else if (pathname === "/memories") setActiveTab("memories");
    else if (pathname === "/alumni") setActiveTab("alumni");
    else if (pathname === "/orders") setActiveTab("orders");
    else if (pathname === "/settings") setActiveTab("settings");
    else if (pathname === "/school-profile") setActiveTab("profile");
    else if (pathname.startsWith("/") && pathname !== "/") {
      const username = pathname.substring(1);
      if (!username.includes("/")) {
        setActiveTab("search");
      }
    }
  }, [location, userType]);

  const handleSearchTabReset = (resetFn: () => void) => {
    searchTabRef.current = resetFn;
  };

  const schoolLookupId = user?.schoolId || user?.id;
  const {
    data: schoolData,
    isLoading: schoolDataLoading,
    isError: schoolDataError,
  } = useQuery<{ id: string; username: string }>({
    queryKey: ["/api/schools", schoolLookupId],
    enabled: !!schoolLookupId && userType === "school" && activeTab === "profile",
  });

  // Render non-search content for viewer users
  const renderViewerContent = () => {
    switch (activeTab) {
      case "home":
        return <DashboardHome />;
      case "library":
        return <LibraryPage />;
      case "profile":
        return <ProfilePage />;
      case "memory-upload":
        return <MemoryUploadPage />;
      default:
        return null;
    }
  };

  const renderSchoolContent = () => {
    switch (activeTab) {
      case "home":
        return <SchoolDashboardHome user={user} />;
      case "yearbooks":
        return <SchoolYearbooks />;
      case "memories":
        return <SchoolMemories />;
      case "alumni":
        return <SchoolAlumni />;
      case "orders":
        return <SchoolOrders user={user} />;
      case "settings":
        return <SchoolSettingsTab user={user} />;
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
        return <SchoolDashboardHome user={user} />;
    }
  };

  return (
    <DashboardLayout
      userType={userType}
      onSearchTabClick={() => {
        // DashboardLayout only fires this when already on /search,
        // so this is always a "reset" action — fully remount SearchPage
        setForcedProfile(undefined);
        setForcedViewerProfile(undefined);
        setSearchResetKey(k => k + 1);
      }}
    >
      {userType === "school" ? (
        renderSchoolContent()
      ) : (
        <>
          {/* SearchPage is always mounted to preserve state across tab switches.
              It is hidden (not destroyed) when another tab is active. */}
          <div style={{ display: activeTab === "search" ? "block" : "none" }}>
            <SearchPage
              key={searchResetKey}
              onRegisterReset={handleSearchTabReset}
              forceSchoolProfile={forcedProfile}
              forceViewerProfile={forcedViewerProfile}
              initialProfileTab={profileTab}
            />
          </div>

          {/* All other tab content — only rendered when active */}
          {activeTab !== "search" && renderViewerContent()}
        </>
      )}
    </DashboardLayout>
  );
}
