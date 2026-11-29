// E-01 d36's landing for an Owner whose Organization has no Store. The Create
// Store form is M-04-U-M1's (A-111; this order's approval); the route exists so
// the shell's guard has somewhere to land.
export default function CreateStorePage() {
  return (
    <main className="mx-auto mt-16 w-96">
      <h1 className="text-lg font-semibold">Create Store</h1>
      <p className="text-sm text-muted-foreground">Your Organization has no Store yet. Create one to begin.</p>
    </main>
  );
}
