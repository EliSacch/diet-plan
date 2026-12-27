import type { ReactNode } from "react";

import { useDocumentTitle } from "../hooks/useDocumentTitle";

import "./PageLayout.css";

/** The content of one signed-in page. `AppLayout` puts the navigation around it. */
export default function PageLayout({ title, children }: { title: string; children: ReactNode }) {
  useDocumentTitle(title);

  return (
    <main className="page-layout">
      <h1 className="page-title">{title}</h1>
      {children}
    </main>
  );
}
