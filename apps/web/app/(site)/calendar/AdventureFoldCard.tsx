"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { CampaignArtworkMotion } from "@/components/fantasy/CampaignArtworkMotion";
import { getCampaignArtworkVideo } from "@/lib/campaignArtworkMotion";
import type { LatestPlayerSession } from "@/lib/latestCampaignSession";
import { SessionRecordingPlayer } from "./SessionRecordingPlayer";
import { recordUsageEvent } from "@/components/analytics/AnalyticsTracker";
import christmas from "./homeChristmas.module.css";
import { christmasTinselUrl, tinselTileHeight, tinselTileWidth } from "./christmasTinsel";

export interface AdventureFoldCardProps {
  campaignId: string;
  campaignName: string;
  href?: string;
  headerImage?: string;
  headerImagePosition?: string;
  headerImageFit?: "cover" | "contain";
  dateLabel?: string;
  nextDateLabel?: string;
  nextStart?: string;
  nextTimeLabel?: string;
  isToday?: boolean;
  sessionNumber?: number;
  sessionTitle: string;
  latestPlayerSession?: LatestPlayerSession;
  summary?: string;
  audioUrl?: string;
}

export function AdventureFoldCard({
  campaignId,
  campaignName,
  href = `/campaigns/${campaignId}`,
  headerImage,
  headerImagePosition = "center",
  headerImageFit = "cover",
  dateLabel,
  nextDateLabel,
  nextStart,
  nextTimeLabel,
  isToday = false,
  sessionNumber,
  sessionTitle,
  latestPlayerSession,
  summary,
  audioUrl,
}: AdventureFoldCardProps) {
  const [isOpen, setIsOpen] = useState(false);
  const hasSummary = Boolean(summary?.trim());
  const artworkVideo = getCampaignArtworkVideo(campaignId, headerImage);
  const priorSessionLabel = [sessionNumber === undefined ? "" : `Session ${sessionNumber}`, sessionTitle]
    .filter(Boolean).join(" - ");

  const paragraphs = (summary ?? "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  return (
    <article
      data-next-game-start={nextStart}
      className="relative overflow-hidden rounded-lg border"
      style={{
        borderColor: "var(--color-bg-border)",
        background: "linear-gradient(135deg, rgba(15,10,26,.82), rgba(8,5,15,.72))",
        boxShadow: "0 14px 38px rgba(0,0,0,.28)",
      }}
    >
      <span
        aria-hidden="true"
        data-home-tinsel
        className={christmas.tinsel}
        style={{
          height: tinselTileHeight,
          backgroundImage: `url(${christmasTinselUrl})`,
          backgroundSize: `${tinselTileWidth}px 100%`,
        }}
      />
      <div className={headerImage ? "grid sm:grid-cols-[13rem_1fr]" : undefined}>
        {headerImage && (
          <div className={`relative ${headerImageFit === "contain" ? "aspect-[3/2]" : "min-h-28 sm:min-h-full"}`}>
            <Link href={href} className="absolute inset-0" aria-label={`Open ${campaignName}`}>
              <Image
                src={headerImage}
                alt={`${campaignName} artwork`}
                fill
                sizes="(min-width: 640px) 13rem, 100vw"
                className={headerImageFit === "contain" ? "object-contain" : "object-cover"}
                style={{ objectPosition: headerImagePosition }}
              />
            </Link>
            {artworkVideo && (
              <CampaignArtworkMotion
                src={artworkVideo}
                fit={headerImageFit}
                position={headerImagePosition}
              />
            )}
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: "linear-gradient(180deg, rgba(8,5,15,.04), rgba(8,5,15,.34))",
              }}
            />
          </div>
        )}

        <div
          role={hasSummary ? "button" : undefined}
          tabIndex={hasSummary ? 0 : undefined}
          aria-expanded={hasSummary ? isOpen : undefined}
          onClick={hasSummary ? () => {
            setIsOpen((open) => {
              if (!open) {
                recordUsageEvent({
                  eventType: "content_open",
                  contentType: "session summary",
                  contentId: `${campaignId}:${sessionNumber ?? sessionTitle}`,
                  contentLabel: `${campaignName} - ${sessionTitle}`,
                });
              }
              return !open;
            });
          } : undefined}
          onKeyDown={
            hasSummary
              ? (event) => {
                  if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                    event.preventDefault();
                    setIsOpen((open) => {
                      if (!open) {
                        recordUsageEvent({
                          eventType: "content_open",
                          contentType: "session summary",
                          contentId: `${campaignId}:${sessionNumber ?? sessionTitle}`,
                          contentLabel: `${campaignName} - ${sessionTitle}`,
                        });
                      }
                      return !open;
                    });
                  }
                }
              : undefined
          }
          className={`flex min-w-0 items-center justify-between gap-4 p-5 ${hasSummary ? "cursor-pointer" : ""}`}
        >
          <div className="min-w-0">
            <h3
              className="font-cinzel mb-2 text-lg leading-snug"
              style={{ color: "var(--color-text-primary)" }}
            >
              <Link
                href={href}
                className="hover:underline"
                onClick={(event) => event.stopPropagation()}
              >
                {campaignName}
              </Link>
            </h3>
            {nextDateLabel && (
              <p className="text-sm leading-relaxed">
                <span
                  className="font-cinzel mr-3 uppercase"
                  style={{ color: "var(--color-accent-gold)" }}
                >
                  Next session
                </span>
                <span style={{ color: "var(--color-accent-arcane)" }}>
                  {nextDateLabel}{nextTimeLabel ? ` - ${nextTimeLabel}` : ""}
                </span>
              </p>
            )}
            {latestPlayerSession && (
              <p className="text-sm leading-relaxed">
                <span className="font-cinzel mr-3 uppercase" style={{ color: "var(--color-accent-gold)" }}>
                  Latest session
                </span>
                <span style={{ color: "var(--color-accent-arcane)" }}>{latestPlayerSession.title}</span>
              </p>
            )}
            {dateLabel && !latestPlayerSession && (
              <p className="text-sm leading-relaxed">
                <span
                  className="font-cinzel mr-3 uppercase"
                  style={{ color: "var(--color-accent-gold)" }}
                >
                  Prior session
                </span>
                <span style={{ color: "var(--color-accent-arcane)" }}>
                  {[dateLabel, priorSessionLabel].filter(Boolean).join(" - ")}
                </span>
              </p>
            )}
          </div>

          <div
            className="flex shrink-0 items-center gap-3 self-start sm:self-center"
            onClick={(event) => event.stopPropagation()}
          >
            {isToday && (
              <span
                className="rounded-full border px-3 py-1 font-cinzel text-[0.65rem] uppercase tracking-[0.2em]"
                style={{
                  background: "rgba(245,158,11,.18)",
                  borderColor: "rgba(245,158,11,.55)",
                  color: "var(--color-accent-gold)",
                  boxShadow: "0 0 18px rgba(245,158,11,.22)",
                }}
              >
                Today
              </span>
            )}
            {audioUrl && (
              <SessionRecordingPlayer
                url={audioUrl}
                label={`${campaignName} - ${priorSessionLabel}`}
                controlLabel={latestPlayerSession ? `${priorSessionLabel} recording` : undefined}
              />
            )}
            {hasSummary && (
              <button
                type="button"
                onClick={() => setIsOpen((open) => {
                  if (!open) {
                    recordUsageEvent({
                      eventType: "content_open",
                      contentType: "session summary",
                      contentId: `${campaignId}:${sessionNumber ?? sessionTitle}`,
                      contentLabel: `${campaignName} - ${sessionTitle}`,
                    });
                  }
                  return !open;
                })}
                title={isOpen ? "Hide session summary" : "Read the session summary"}
                aria-label={isOpen ? "Hide session summary" : "Read the session summary"}
                aria-expanded={isOpen}
                className="transition-colors hover:opacity-80"
                style={{ color: "var(--color-accent-gold)" }}
              >
                <ChevronDown
                  className={`h-5 w-5 transition-transform ${isOpen ? "rotate-180" : ""}`}
                  aria-hidden="true"
                />
              </button>
            )}
          </div>
        </div>
      </div>

      {isOpen && hasSummary && (
        <div
          className="border-t px-6 py-5"
          style={{ borderColor: "var(--color-bg-border)" }}
        >
          <p
            className="font-cinzel mb-3 text-xs uppercase tracking-[0.24em]"
            style={{ color: "var(--color-accent-gold)" }}
          >
            {latestPlayerSession ? `${priorSessionLabel} Summary` : "Session Summary"}
          </p>
          <div className="space-y-3">
            {paragraphs.map((paragraph, index) => (
              <p
                key={index}
                className="text-sm leading-relaxed"
                style={{ color: "var(--color-text-secondary)" }}
              >
                {paragraph}
              </p>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}
