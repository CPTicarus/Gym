import { Navigate, Outlet, useLocation } from "react-router-dom";

import MembershipRequiredNotice from "../components/users/MembershipRequiredNotice.jsx";
import { getRoleHome } from "../constants/navigation.js";
import { useAuth } from "../hooks/useAuth.js";

export default function ProtectedRoute({ allowedRoles, requireMemberAccess = false }) {
  const { isAuthenticated, isLoading, role, user } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <div className="page-loading">در حال بارگذاری…</div>;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (allowedRoles && !allowedRoles.includes(role)) {
    return <Navigate to={getRoleHome(user)} replace />;
  }

  if (requireMemberAccess && user?.member_access_locked) {
    return <MembershipRequiredNotice key={location.pathname} />;
  }

  return <Outlet />;
}
