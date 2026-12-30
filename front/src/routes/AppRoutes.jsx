import { Navigate, Route, Routes } from "react-router-dom";

import { getRoleHome } from "../constants/navigation.js";
import { useAuth } from "../hooks/useAuth.js";
import AppLayout from "../layouts/AppLayout.jsx";
import AccountingPage from "../pages/accounting/AccountingPage.jsx";
import LoginPage from "../pages/auth/LoginPage.jsx";
import SignupPage from "../pages/auth/SignupPage.jsx";
import BlogFormPage from "../pages/blog/BlogFormPage.jsx";
import BlogListPage from "../pages/blog/BlogListPage.jsx";
import BlogPostPage from "../pages/blog/BlogPostPage.jsx";
import ChatPage from "../pages/chat/ChatPage.jsx";
import DashboardPage from "../pages/dashboard/DashboardPage.jsx";
import DietBuilderPage from "../pages/diet/DietBuilderPage.jsx";
import DietListPage from "../pages/diet/DietListPage.jsx";
import FoodListPage from "../pages/foods/FoodListPage.jsx";
import MoveFormPage from "../pages/moves/MoveFormPage.jsx";
import MoveListPage from "../pages/moves/MoveListPage.jsx";
import GymSessionPage from "../pages/my/GymSessionPage.jsx";
import MyBodyPage from "../pages/my/MyBodyPage.jsx";
import MyDietPlansPage from "../pages/my/MyDietPlansPage.jsx";
import MySupplementsPage from "../pages/my/MySupplementsPage.jsx";
import MyWorkoutPlansPage from "../pages/my/MyWorkoutPlansPage.jsx";
import PlanBuilderPage from "../pages/plans/PlanBuilderPage.jsx";
import PlanListPage from "../pages/plans/PlanListPage.jsx";
import SettingsPage from "../pages/settings/SettingsPage.jsx";
import SystemSettingsPage from "../pages/settings/SystemSettingsPage.jsx";
import SupplementBuilderPage from "../pages/supplements/SupplementBuilderPage.jsx";
import SupplementListPage from "../pages/supplements/SupplementListPage.jsx";
import UserDetailPage from "../pages/users/UserDetailPage.jsx";
import ProtectedRoute from "./ProtectedRoute.jsx";

// Index route ("/") sends each role to its own home instead of a fixed
// path — staff land on the dashboard, members on their assigned plan.
function RoleHome() {
  const { role } = useAuth();
  return <Navigate to={getRoleHome(role)} replace />;
}

export default function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      {/* Only does anything in a self sign-up gym — see SignupPage. */}
      <Route path="/signup" element={<SignupPage />} />

      <Route element={<ProtectedRoute />}>
        <Route element={<AppLayout />}>
          <Route index element={<RoleHome />} />

          <Route path="/settings" element={<SettingsPage />} />

          <Route element={<ProtectedRoute allowedRoles={["admin"]} />}>
            <Route path="/system-settings" element={<SystemSettingsPage />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={["trainer", "admin", "accounting"]} />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/users/:userId" element={<UserDetailPage />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={["trainer", "admin"]} />}>
            <Route path="/plans" element={<PlanListPage />} />
            <Route path="/plans/:planId" element={<PlanBuilderPage />} />
            <Route path="/foods" element={<FoodListPage />} />
            <Route path="/diet" element={<DietListPage />} />
            <Route path="/diet/:planId" element={<DietBuilderPage />} />
            <Route path="/supplements" element={<SupplementListPage />} />
            <Route path="/supplements/:planId" element={<SupplementBuilderPage />} />
            <Route path="/moves/new" element={<MoveFormPage />} />
            <Route path="/moves/:moveId/edit" element={<MoveFormPage />} />
            <Route path="/blog/new" element={<BlogFormPage />} />
            <Route path="/blog/:postId/edit" element={<BlogFormPage />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={["admin", "accounting"]} />}>
            <Route path="/accounting" element={<AccountingPage />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={["member"]} />}>
            <Route path="/my-body" element={<MyBodyPage />} />
            <Route element={<ProtectedRoute requireMemberAccess />}>
              <Route path="/my-plans" element={<MyWorkoutPlansPage />} />
              <Route path="/my-plans/session/:assignmentId" element={<GymSessionPage />} />
              <Route path="/my-diet" element={<MyDietPlansPage />} />
              <Route path="/my-supplements" element={<MySupplementsPage />} />
            </Route>
          </Route>

          <Route element={<ProtectedRoute requireMemberAccess />}>
            <Route element={<ProtectedRoute allowedRoles={["member", "trainer"]} />}>
              <Route path="/chat/:partnerId?" element={<ChatPage />} />
            </Route>
            <Route path="/moves" element={<MoveListPage />} />
            <Route path="/blog" element={<BlogListPage />} />
            <Route path="/blog/:postId" element={<BlogPostPage />} />
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
