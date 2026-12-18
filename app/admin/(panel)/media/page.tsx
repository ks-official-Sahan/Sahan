import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Container, Stack, Text } from "@mantine/core";

import MediaLibrary from "@/components/admin/media/MediaLibrary";
import { getOptionalUser, hasPermission } from "@/lib/auth/dal";
import { Suspense } from "react";
import PanelLoading from "@/app/admin/(panel)/loading";

export const metadata: Metadata = {
  title: "Media",
  robots: "noindex",
};

async function MediaPageContent() {
  const user = await getOptionalUser();
  if (!user || user.mustChangePassword || !hasPermission(user, "viewMedia")) return notFound();

  return (
    <Container>
      <Stack gap="lg">
        <div>
          <Text component="h1" size="xl" fw={700}>Media Library</Text>
          <Text size="sm" c="dimmed">Search, upload and manage images and documents.</Text>
        </div>
        <MediaLibrary canUpload={hasPermission(user, "uploadMedia")} />
      </Stack>
    </Container>
  );
}

export default function MediaPage() {
  return (
    <Suspense fallback={<PanelLoading />}>
      <MediaPageContent />
    </Suspense>
  );
}
