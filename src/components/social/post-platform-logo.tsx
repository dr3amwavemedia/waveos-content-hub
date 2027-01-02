import google from "@/assets/platform-logos/google.svg?url";
import tiktok from "@/assets/platform-logos/tiktok.svg?url";
import x from "@/assets/platform-logos/x.svg?url";
import pinterest from "@/assets/platform-logos/pinterest.svg?url";
import threads from "@/assets/platform-logos/threads.svg?url";
import { Facebook, Instagram, Linkedin, Youtube } from "lucide-react";
import type { SocialPlatform } from "@/hooks/use-content";

const icons = { instagram: Instagram, facebook: Facebook, linkedin: Linkedin, youtube: Youtube };
const assets: Partial<Record<SocialPlatform, string>> = {
  gmb: google, tiktok, x, pinterest, threads,
};

export function PostPlatformLogo({ platform }: { platform: SocialPlatform }) {
  const Icon = icons[platform as keyof typeof icons];
  if (Icon) return <Icon aria-hidden="true" className="size-4 shrink-0" />;
  const asset = assets[platform];
  return asset ? <img alt="" aria-hidden="true" src={asset} className="size-4 shrink-0 object-contain" /> : null;
}
