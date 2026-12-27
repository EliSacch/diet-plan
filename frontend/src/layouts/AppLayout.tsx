import { ViewTransition } from "react";

import { Outlet, useLocation } from "react-router-dom";

import { useSessionContext } from "../hooks/useSessionContext";

import NavBar from "../components/NavBar";

import "./AppLayout.css";

/**
 * The frame around every signed-in page. The navigation stays mounted while the page inside it
 * changes, so only the page fades.
 */
export default function AppLayout() {
  const session = useSessionContext();
  const { pathname } = useLocation();

  if (session.status !== "signedIn") {
    return <Outlet />;
  }

  return (
    <div className="app-layout">
      <NavBar />
      <div className="app-layout-content">
        {/* The key makes a new page leave and enter. A change inside a page, such as another
            date, keeps the key and does not fade. */}
        <ViewTransition key={pathname} enter="page-enter" exit="page-exit" default="none">
          <Outlet />
        </ViewTransition>
      </div>
    </div>
  );
}
