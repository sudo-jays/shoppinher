"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { LocateFixed, MapPin, X } from "lucide-react";

const LeafletMapInner = dynamic(() => import("./leaflet-map-inner"), {
  ssr: false,
  loading: () => (
    <div className="flex h-64 w-full items-center justify-center rounded-xl border border-border bg-secondary text-sm text-muted-foreground">
      Loading map…
    </div>
  ),
});

const DEFAULT_LAT = 11.5853;
const DEFAULT_LNG = 122.7511;

export function MapPinPicker({
  lat,
  lng,
  tileUrl,
  onChange,
}: {
  lat: string;
  lng: string;
  tileUrl: string;
  onChange: (lat: string, lng: string) => void;
}) {
  const [geoMessage, setGeoMessage] = useState<string | null>(null);
  const latNumber = Number(lat);
  const lngNumber = Number(lng);
  const hasPin =
    lat.trim() !== "" &&
    lng.trim() !== "" &&
    Number.isFinite(latNumber) &&
    Number.isFinite(lngNumber) &&
    latNumber >= -90 &&
    latNumber <= 90 &&
    lngNumber >= -180 &&
    lngNumber <= 180;
  const centerLat = hasPin ? latNumber : DEFAULT_LAT;
  const centerLng = hasPin ? lngNumber : DEFAULT_LNG;

  const pick = (nextLat: number, nextLng: number) => {
    setGeoMessage(null);
    onChange(nextLat.toFixed(6), nextLng.toFixed(6));
  };

  const useMyLocation = () => {
    if (!("geolocation" in navigator)) {
      setGeoMessage("Location is not available in this browser. You can type the pin below.");
      return;
    }
    setGeoMessage("Finding your location…");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        pick(position.coords.latitude, position.coords.longitude);
      },
      () => {
        setGeoMessage("Could not get your location. Tap the map or type the pin below.");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={useMyLocation}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-background px-3 text-sm font-semibold hover:bg-secondary"
        >
          <LocateFixed className="size-4 text-brand-plum" aria-hidden="true" />
          Use my location
        </button>
        {hasPin ? (
          <button
            type="button"
            onClick={() => {
              onChange("", "");
              setGeoMessage(null);
            }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-sm font-medium text-muted-foreground hover:bg-secondary"
          >
            <X className="size-4" aria-hidden="true" />
            Clear pin
          </button>
        ) : null}
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
          <MapPin className="size-3.5" aria-hidden="true" />
          Tap the map or drag the marker
        </span>
      </div>
      <div className="overflow-hidden rounded-xl border border-border">
        <LeafletMapInner
          lat={centerLat}
          lng={centerLng}
          tileUrl={tileUrl}
          onPick={pick}
        />
      </div>
      {geoMessage ? <p className="text-xs text-muted-foreground">{geoMessage}</p> : null}
      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer font-medium">Enter coordinates manually</summary>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1">
            Latitude
            <input
              value={lat}
              onChange={(event) => onChange(event.target.value, lng)}
              inputMode="decimal"
              placeholder="11.585300"
              className="h-10 rounded-lg border border-input bg-background px-2 text-base text-foreground sm:text-sm"
            />
          </label>
          <label className="flex flex-col gap-1">
            Longitude
            <input
              value={lng}
              onChange={(event) => onChange(lat, event.target.value)}
              inputMode="decimal"
              placeholder="122.751100"
              className="h-10 rounded-lg border border-input bg-background px-2 text-base text-foreground sm:text-sm"
            />
          </label>
        </div>
      </details>
    </div>
  );
}
