import { apiFetch, uploadFile } from "./api";

export type PosterStep = { title: string; description: string };

export type PosterContent = {
  enabled: boolean;
  badge: string;
  title: string;
  subtitle: string;
  steps: PosterStep[];
  footnote: string;
  imageUrl: string;
  imageAlt: string;
  videoUrl: string;
  videoLabel: string;
  ctaLabel: string;
  ctaHref: string;
  secondaryLabel: string;
  secondaryHref: string;
  backgroundColor: string;
  textColor: string;
  accentColor: string;
  columns: number;
};

export type AdminPoster = {
  key: string;
  name: string;
  route: string;
  customized: boolean;
  updatedAt: string | null;
  content: PosterContent;
};

export async function fetchPoster(key: string) {
  const data = await apiFetch<{ poster: PosterContent }>(`/posters/${key}`);
  return data.poster;
}

export async function fetchAdminPosters() {
  const data = await apiFetch<{ posters: AdminPoster[] }>("/admin/posters");
  return data.posters;
}

export async function saveAdminPoster(key: string, content: PosterContent) {
  const data = await apiFetch<{ poster: PosterContent }>(`/admin/posters/${key}`, {
    method: "PUT",
    body: JSON.stringify(content),
  });
  return data.poster;
}

export async function resetAdminPoster(key: string) {
  const data = await apiFetch<{ poster: PosterContent }>(`/admin/posters/${key}`, { method: "DELETE" });
  return data.poster;
}

export async function uploadAdminPosterImage(file: File) {
  const formData = new FormData();
  formData.append("image", file);
  const data = await uploadFile<{ url: string }>("/admin/posters/image", formData);
  return data.url;
}
