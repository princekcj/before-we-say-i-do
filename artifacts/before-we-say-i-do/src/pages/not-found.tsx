import { Link } from "wouter";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-6">
      <div className="text-center max-w-md">
        <h1 className="text-8xl font-serif text-primary/30 mb-6">404</h1>
        <h2 className="text-3xl font-serif text-foreground mb-4">Page not found</h2>
        <p className="text-muted-foreground text-lg mb-8">
          The page you are looking for has wandered off the path.
        </p>
        <Link href="/">
          <Button className="rounded-full px-8">Return Home</Button>
        </Link>
      </div>
    </div>
  );
}
