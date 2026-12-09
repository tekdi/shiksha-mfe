/* eslint-disable no-empty */
/* eslint-disable @nx/enforce-module-boundaries */
"use client";

import React, { useEffect } from "react";
import { FontSizeProvider } from "../context/FontSizeContext";
import { UnderlineLinksProvider } from "../context/UnderlineLinksContext";
import { telemetryFactory } from "../utils/telemtery";
import AuthGuard from "../components/AuthGuard/AuthGuard";
import SupportSessionBanner from "../components/Support/SupportSessionBanner";
export default function ClientLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  useEffect(() => {
    telemetryFactory.init();
    // Set userId in cookies for cross-port access
    const currentUserId = localStorage.getItem("userId");
   
    
    if (currentUserId) {
      const domain = window.location.hostname;
      const cookieValue = `userId=${currentUserId}; path=/; domain=${domain}; SameSite=Lax; Secure=false`;
      document.cookie = cookieValue;
     
      
      // Also try setting without domain restriction
      const cookieValueNoDomain = `userId=${currentUserId}; path=/; SameSite=Lax; Secure=false`;
      document.cookie = cookieValueNoDomain;
     
    } else {
    }

    // Listen for force logout events from other tabs
    const handleForceLogout = (event: CustomEvent) => {
      // Clear all storage
      try {
        const role = localStorage.getItem("userRole")?.trim().toUpperCase();
        const redirectPath = (role === "CFL" || role === "DI") ? "/swadhaar-login" : "/login";

        localStorage.clear();
        sessionStorage.clear();

        // Clear all cookies
        document.cookie.split(";").forEach(function (c) {
          document.cookie = c
            .replace(/^ +/, "")
            .replace(
              /=.*/,
              "=;expires=" + new Date().toUTCString() + ";path=/"
            );
        });

        // Redirect to login page
        window.location.href = redirectPath;
      } catch (error) {
        console.error("Error during force logout:", error);
        // Fallback redirect
        window.location.href = "/login";
      }
    };

    // Add event listener for force logout
    window.addEventListener("forceLogout", handleForceLogout as EventListener);

    // Cleanup event listener on unmount
    return () => {
      window.removeEventListener(
        "forceLogout",
        handleForceLogout as EventListener
      );
    };
  }, []);

  return (
    <AuthGuard>
     <SupportSessionBanner />
      <FontSizeProvider>
        <UnderlineLinksProvider>{children}</UnderlineLinksProvider>
      </FontSizeProvider>
    </AuthGuard>
  );
}