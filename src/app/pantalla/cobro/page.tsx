import { Suspense } from "react";
import type { Metadata } from "next";
import PantallaClient from "@/components/PantallaClient";

export const metadata: Metadata = { title: "Pantalla de cobro · Numo" };

export default function Page() {
  return <Suspense><PantallaClient /></Suspense>;
}
