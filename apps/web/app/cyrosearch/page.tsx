import type { Metadata } from "next";
import { Suspense } from "react";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import CryoSearchApp from "@/components/LMS/CryoSearchApp";
import GlobalLoader from "@/components/GlobalLoader";
import ServicePoster from "@/components/posters/ServicePoster";

export const metadata: Metadata = {
  title: "CryoSearch | CellsInVitro Cell Banking Repository",
  description:
    "Smart cryopreservation inventory and 2D grid repository for cell lines, cryovials, dewars, and bench solution calculations.",
};

export default function CyroSearchPage() {
  return (
    <main className="cryosearch-theme min-h-screen overflow-x-hidden bg-slate-50 flex flex-col">
      <Navbar />
      <div className="flex-1 pt-24 sm:pt-28">
        <ServicePoster posterKey="cryosearch" className="mx-auto mb-6 w-full max-w-7xl px-4 sm:px-6 lg:px-8" />
        <Suspense fallback={<GlobalLoader fullScreen={false} sublabel="Loading CryoSearch..." />}>
          <CryoSearchApp showMasterBreadcrumb />
        </Suspense>
      </div>
      <Footer />
    </main>
  );
}
