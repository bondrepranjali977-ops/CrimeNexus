import React from "react";

interface LogoProps {
  className?: string;
  showSubtitle?: boolean;
  dark?: boolean;
}

export function CrimeNexusLogo({ className = "", showSubtitle = false, dark = false }: LogoProps) {
  return (
    <div className={`inline-flex items-center gap-3 ${className}`}>
      <svg
        width="38"
        height="38"
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="CrimeNexus Shield Network Logo"
        className="shrink-0"
      >
        {/* Outer Security Shield */}
        <path
          d="M20 3L6 8.6V18.8C6 27.6 11.9 35.6 20 38C28.1 35.6 34 27.6 34 18.8V8.6L20 3Z"
          fill="#1B2B49"
          stroke="#2563EB"
          strokeWidth="2"
        />
        {/* Connected-Node Network Links */}
        <line x1="20" y1="12" x2="13" y2="21" stroke="#60A5FA" strokeWidth="1.7" />
        <line x1="20" y1="12" x2="27" y2="21" stroke="#60A5FA" strokeWidth="1.7" />
        <line x1="13" y1="21" x2="27" y2="21" stroke="#60A5FA" strokeWidth="1.7" />
        <line x1="13" y1="21" x2="20" y2="29" stroke="#93C5FD" strokeWidth="1.7" />
        <line x1="27" y1="21" x2="20" y2="29" stroke="#93C5FD" strokeWidth="1.7" />
        {/* Network Nodes */}
        <circle cx="20" cy="12" r="2.7" fill="#3B82F6" stroke="#FFFFFF" strokeWidth="1.2" />
        <circle cx="13" cy="21" r="2.5" fill="#FFFFFF" stroke="#2563EB" strokeWidth="1.2" />
        <circle cx="27" cy="21" r="2.5" fill="#FFFFFF" stroke="#2563EB" strokeWidth="1.2" />
        <circle cx="20" cy="29" r="2.5" fill="#60A5FA" stroke="#FFFFFF" strokeWidth="1.2" />
      </svg>
      <div className="leading-tight">
        <div className={`text-base font-bold tracking-tight ${dark ? "text-white" : "text-[#101B33]"}`}>
          Crime<span className="text-[#2563EB]">Nexus</span>
        </div>
        {showSubtitle && (
          <div className={`text-[11px] font-medium ${dark ? "text-slate-300" : "text-slate-500"}`}>
            Criminal Network Intelligence
          </div>
        )}
      </div>
    </div>
  );
}
