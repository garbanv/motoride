/** Full-screen tools (route builder, later navigation): no app chrome. */
export default function FullscreenLayout({ children }: LayoutProps<"/">) {
  return <div className="min-h-dvh">{children}</div>;
}
