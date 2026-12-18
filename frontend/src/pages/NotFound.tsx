import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="py-20 text-center">
      <h1 className="text-3xl font-semibold">Page not found</h1>
      <p className="mt-2 text-muted-foreground">That page does not exist.</p>
      <Button asChild className="mt-6"><Link to="/dashboard">Go to the dashboard</Link></Button>
    </div>
  );
}
