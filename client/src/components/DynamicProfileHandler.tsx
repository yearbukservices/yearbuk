import { useParams, useRoute } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import UnifiedDashboard from "@/pages/unified-dashboard";
import StandaloneSchoolProfileWrapper from "@/pages/standalone-school-profile-wrapper";
import PublicViewerProfile from "@/pages/public-viewer-profile";
import PublicOrganizationProfile from "@/pages/public-organization-profile";
import { useLocation } from "wouter";

export default function DynamicProfileHandler() {
  const { schoolUsername } = useParams();
  const { user, isLoading: authLoading } = useAuth();
  const { data: organizationDashboardData, isLoading: organizationContextLoading } = useQuery<{ contexts: Array<{ organizationId: string }> }>({
    queryKey: ["/api/me/organization-dashboard-context", user?.id],
    enabled: !!user && user.userType !== "school" && user.userType !== "super_admin",
    queryFn: async () => {
      const headers: Record<string, string> = { Authorization: `Bearer ${user?.id || ""}` };
      if (user?.authVersion !== undefined) headers["X-Auth-Version"] = String(user.authVersion);
      const response = await fetch("/api/me/organization-dashboard-context", { credentials: "include", headers });
      if (!response.ok) throw new Error("Could not verify organization access");
      return response.json();
    },
  });
  const organizationContexts = organizationDashboardData?.contexts || [];
  const isOrganizationManager = user?.userType !== "school" && organizationContexts.length > 0;
  const [, setLocation] = useLocation();

  // Check which tab we're on based on the URL
  const [matchMemories] = useRoute("/:schoolUsername/memories");
  const [matchYearbooks] = useRoute("/:schoolUsername/yearbooks");
  const [matchAlumni] = useRoute("/:schoolUsername/alumni");
  const [matchConnections] = useRoute("/:schoolUsername/connections");

  const initialTab = matchYearbooks ? "yearbooks" : (matchAlumni || matchConnections) ? "connections" : "memories";

  // Check if the username belongs to a school
  const { data: schoolData, isLoading: schoolLoading, isError: schoolError } = useQuery({
    queryKey: ["/api/schools/by-username", schoolUsername],
    queryFn: async () => {
      const res = await fetch(`/api/schools/by-username/${schoolUsername}`);
      if (!res.ok) throw new Error("Not a school");
      return res.json();
    },
    retry: false,
    enabled: !!schoolUsername,
  });

  // Resolve canonical organization slugs before falling back to personal usernames.
  const { data: organizationData, isLoading: organizationLoading, isError: organizationError } = useQuery({
    queryKey: ["/api/organizations/by-slug", schoolUsername],
    queryFn: async () => {
      const res = await fetch("/api/organizations/by-slug/" + encodeURIComponent(schoolUsername || ""));
      if (!res.ok) throw new Error("Not an organization");
      return res.json();
    },
    retry: false,
    enabled: !!schoolUsername && !schoolLoading && !!schoolError,
  });

  // Only resolve a personal profile after school and organization lookups fail.
  const { data: userData, isLoading: userLoading } = useQuery({

    queryKey: ["/api/users/by-username", schoolUsername],
    queryFn: async () => {
      const res = await fetch(`/api/users/by-username/${schoolUsername}`);
      if (!res.ok) throw new Error("Not a user");
      return res.json();
    },
    retry: false,
    enabled: !!schoolUsername && !schoolLoading && !!schoolError && organizationError,
  });

  const isLoading = authLoading || organizationContextLoading || schoolLoading || (!!schoolError && (organizationLoading || (!!organizationError && userLoading)));

  if (isLoading) {
    return null;
  }

  // Organization accounts have their own public profile.
  if (schoolError && !organizationError && organizationData) {
    const belongsToOrganization = organizationContexts.some(context => context.organizationId === organizationData.id);
    return <PublicOrganizationProfile organization={organizationData} memoriesOnly={isOrganizationManager && !belongsToOrganization} />;
  }

  // It's a viewer/user profile
  if (schoolError && organizationError && userData) {
    if (user) {
      // Logged-in: show viewer profile inside the dashboard (with sidebar)
      return <UnifiedDashboard forceViewerProfile={schoolUsername} />;
    } else {
      // Not logged in: show full-page viewer profile with background
      return (
        <div className="min-h-screen bg-gradient-to-br from-slate-900 via-blue-900 to-indigo-900">
          <PublicViewerProfile
            username={schoolUsername!}
            onBack={() => setLocation("/search")}
          />
        </div>
      );
    }
  }

  // It's a school profile — use existing school profile layout
  if (user) {
    return <UnifiedDashboard forceSchoolProfile={schoolUsername} initialTab={initialTab} />;
  } else {
    return <StandaloneSchoolProfileWrapper schoolUsername={schoolUsername!} initialTab={initialTab} />;
  }
}
