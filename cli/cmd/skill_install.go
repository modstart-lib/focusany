package cmd

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"focusany-cli/internal"

	"github.com/spf13/cobra"
)

// skillPackage describes one skill package shipped with the CLI: the folder
// name it gets under <tool>/skills, the source directory names to look for in
// the repository (new name first, old name kept for compatibility) and the
// environment variable that overrides the source directory.
type skillPackage struct {
	target  string
	sources []string
	env     string
}

var skillPackages = []skillPackage{
	{target: "focusany-plugin", sources: []string{"focusany-plugin-dev", "focusany-plugin"}, env: "FOCUSANY_SKILL_DIR"},
	{target: "focusany-cli", sources: []string{"focusany-cli"}, env: "FOCUSANY_CLI_SKILL_DIR"},
}

var skillTools = []string{"claude", "cursor", "agents"}

var (
	skillInstallTarget string
	skillInstallDryRun bool
	skillInstallPrint  bool
)

func homeDir() string {
	h, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return h
}

// skillTargetRoot returns <tool>/skills for claude, cursor or agents.
func skillTargetRoot(tool string) (string, error) {
	home := homeDir()
	if home == "" {
		return "", fmt.Errorf("cannot resolve home directory")
	}
	switch tool {
	case "claude":
		return filepath.Join(home, ".claude", "skills"), nil
	case "cursor":
		return filepath.Join(home, ".cursor", "skills"), nil
	case "agents":
		return filepath.Join(home, ".agents", "skills"), nil
	default:
		return "", fmt.Errorf("unknown target %q (use claude, cursor or agents)", tool)
	}
}

func skillTargetDir(tool string, pkg skillPackage) (string, error) {
	root, err := skillTargetRoot(tool)
	if err != nil {
		return "", err
	}
	return filepath.Join(root, pkg.target), nil
}

// findSkillSource looks for a skill package in the known source locations.
func findSkillSource(pkg skillPackage) (string, error) {
	candidates := []string{}
	if dir := os.Getenv(pkg.env); dir != "" {
		candidates = append(candidates, dir)
	}
	bases := []string{}
	if cfg, err := internal.LoadClientConfig(); err == nil && cfg.DataRoot != "" {
		bases = append(bases, cfg.DataRoot)
	}
	if cwd, err := os.Getwd(); err == nil {
		bases = append(bases, cwd)
	}
	if exe, err := os.Executable(); err == nil {
		exeDir := filepath.Dir(exe)
		bases = append(bases, exeDir,
			filepath.Join(exeDir, ".."),
			filepath.Join(exeDir, "..", "Resources"), // macOS app bundle: Contents/Resources
			filepath.Join(exeDir, "..", "resources"), // Windows / Linux: resources
		)
	}
	for _, base := range bases {
		for _, name := range pkg.sources {
			candidates = append(candidates, filepath.Join(base, "skills", name))
		}
	}
	for _, candidate := range candidates {
		if info, err := os.Stat(filepath.Join(candidate, "SKILL.md")); err == nil && !info.IsDir() {
			abs, _ := filepath.Abs(candidate)
			return abs, nil
		}
	}
	return "", fmt.Errorf("skill package %s not found (looked for %s under skills/); set %s to its directory",
		pkg.target, strings.Join(pkg.sources, ", "), pkg.env)
}

func listFiles(root string) ([]string, error) {
	files := []string{}
	err := filepath.Walk(root, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		if info.IsDir() {
			return nil
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		files = append(files, rel)
		return nil
	})
	sort.Strings(files)
	return files, err
}

func copyDir(src, dest string) error {
	if err := os.MkdirAll(dest, 0o755); err != nil {
		return err
	}
	return filepath.Walk(src, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(src, path)
		if err != nil {
			return err
		}
		target := filepath.Join(dest, rel)
		if info.IsDir() {
			return os.MkdirAll(target, 0o755)
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		return os.WriteFile(target, data, info.Mode())
	})
}

var skillInstallCmd = &cobra.Command{
	Use:   "install",
	Short: "Install the focusany-plugin and focusany-cli skills into an AI coding tool",
	Long: "Copy the bundled skill packages into a tool's skills directory:\n" +
		"  claude -> ~/.claude/skills/{focusany-plugin,focusany-cli}\n" +
		"  cursor -> ~/.cursor/skills/{focusany-plugin,focusany-cli}\n" +
		"  agents -> ~/.agents/skills/{focusany-plugin,focusany-cli}\n" +
		"Use --dry-run to list what would be written, --print to print the SKILL.md files.",
	RunE: func(cmd *cobra.Command, args []string) error {
		if _, err := skillTargetRoot(skillInstallTarget); err != nil {
			return err
		}
		total := 0
		var missing []string
		for _, pkg := range skillPackages {
			src, err := findSkillSource(pkg)
			if err != nil {
				missing = append(missing, pkg.target)
				continue
			}
			total++

			if skillInstallPrint {
				data, err := os.ReadFile(filepath.Join(src, "SKILL.md"))
				if err != nil {
					return err
				}
				fmt.Printf("===== %s/SKILL.md (source: %s) =====\n", pkg.target, src)
				fmt.Print(string(data))
				fmt.Println()
				continue
			}

			dest, err := skillTargetDir(skillInstallTarget, pkg)
			if err != nil {
				return err
			}
			files, err := listFiles(src)
			if err != nil {
				return err
			}
			if skillInstallDryRun {
				fmt.Printf("source: %s\n", src)
				fmt.Printf("target: %s\n", dest)
				for _, file := range files {
					fmt.Println("  " + file)
				}
				continue
			}
			if err := copyDir(src, dest); err != nil {
				return err
			}
			fmt.Printf("installed %s -> %s (%d files)\n", src, dest, len(files))
		}
		if len(missing) > 0 {
			fmt.Fprintf(os.Stderr, "warning: skill package(s) not found: %s\n", strings.Join(missing, ", "))
		}
		if total == 0 {
			return fmt.Errorf("no skill package found")
		}
		return nil
	},
}

var skillUninstallCmd = &cobra.Command{
	Use:   "uninstall",
	Short: "Remove the focusany-plugin and focusany-cli skills from a tool",
	RunE: func(cmd *cobra.Command, args []string) error {
		if _, err := skillTargetRoot(skillInstallTarget); err != nil {
			return err
		}
		for _, pkg := range skillPackages {
			dest, err := skillTargetDir(skillInstallTarget, pkg)
			if err != nil {
				return err
			}
			if _, err := os.Stat(dest); os.IsNotExist(err) {
				fmt.Printf("not installed: %s\n", dest)
				continue
			}
			if err := os.RemoveAll(dest); err != nil {
				return err
			}
			fmt.Printf("removed %s\n", dest)
		}
		return nil
	},
}

var skillListCmd = &cobra.Command{
	Use:   "list",
	Short: "Show where the skills are installed",
	RunE: func(cmd *cobra.Command, args []string) error {
		for _, tool := range skillTools {
			for _, pkg := range skillPackages {
				dest, err := skillTargetDir(tool, pkg)
				if err != nil {
					return err
				}
				status := "missing"
				if info, err := os.Stat(filepath.Join(dest, "SKILL.md")); err == nil && !info.IsDir() {
					status = "installed"
				}
				fmt.Printf("%-8s %-15s %-10s %s\n", tool, pkg.target, status, dest)
			}
		}
		return nil
	},
}

func init() {
	skillInstallCmd.Flags().StringVar(&skillInstallTarget, "target", "claude", "claude, cursor or agents")
	skillInstallCmd.Flags().BoolVar(&skillInstallDryRun, "dry-run", false, "list files without writing")
	skillInstallCmd.Flags().BoolVar(&skillInstallPrint, "print", false, "print the SKILL.md files")
	skillUninstallCmd.Flags().StringVar(&skillInstallTarget, "target", "claude", "claude, cursor or agents")

	skillCmd.AddCommand(skillListCmd)
	skillCmd.AddCommand(skillInstallCmd)
	skillCmd.AddCommand(skillUninstallCmd)
}
