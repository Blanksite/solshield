import Lean
import LeanSVM

open Lean
open LeanSVM.Compiler
open LeanSVM.SBPF

def main (args : List String) : IO UInt32 := do
  let outPath : System.FilePath :=
    match args.filter (· != "--certify") with
    | [p] => ⟨p⟩
    | _ => ⟨"build/solshield_policy.so"⟩

  initSearchPath (← findSysroot)
  let sp ← searchPathRef.get
  searchPathRef.set (⟨".lake/build/lib/lean"⟩ :: ⟨".lake/packages/lean-svm/.lake/build/lib/lean"⟩ :: sp)

  let env ← importModules #[{ module := `SolShieldSVM.PolicyGuard }] {}
  let opts : CompileOptions := { dumpIR := false, dumpAsm := false }
  match compileEntrypointCertified env `SolShieldSVM.PolicyGuard.entrypoint opts with
  | .error err =>
    IO.eprintln s!"compile error: {err}"
    return 1
  | .ok res =>
    if let some parent := outPath.parent then
      IO.FS.createDirAll parent
    IO.FS.writeBinFile outPath res.elfBytes
    IO.println res.formatCertStats
    IO.println s!"  output       : {outPath}"
    IO.println s!"  elf_bytes    : {res.elfBytes.size}"
    return 0
