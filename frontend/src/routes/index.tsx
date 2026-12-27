import { Route, Routes } from "react-router-dom";

import AppLayout from "../layouts/AppLayout.tsx";
import RequireSession from "./RequireSession.tsx";
import Root from "./Root.tsx";

import ActiveDietPlan from "../pages/ActiveDietPlan.tsx";
import NotFound from "../pages/NotFound.tsx";
import Profile from "../pages/Profile.tsx";
import WeeklyPlan from "../pages/WeeklyPlan.tsx";

export default function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/" element={<Root />} />
        <Route element={<RequireSession />}>
          <Route path="/weekly-plan" element={<WeeklyPlan />} />
          <Route path="/diet-plan" element={<ActiveDietPlan />} />
          <Route path="/profile" element={<Profile />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
