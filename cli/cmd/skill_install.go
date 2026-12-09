package cmd

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"

	"focusany-cli/internal"

	"github.com/spf13/cobra"
)

const skillPackageName = "focusany-plugin"

// skillSourceNames: 仓库内技能源目录，优先新目录名，兼容旧目录名
var skillSourceNames = []string{"focusany-plugin-dev", "focusany-plugin"}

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

func skillTargetDir(target string) (string, error) {
	home := homeDir()
	if home == "" {
		return "", fmt.Errorf("cannot resolve home directory")
	}
	switch target {
	case "claude":
		return filepath.Join(home, ".claude", "skills", skillPackageName), nil
	case "cursor":
		return filepath.Join(home, ".cursor", "skills", skillPackageName), nil
	case "agents":
		return filepath.Join(home, ".agents", "skills", skillPackageName), nil
	default:
		return "", fmt.Errorf("unknown target %q (use claude, cursor or agents)", target)
	}
}

// findSkillSource looks for the bundled focusany-plugin-dev skill package.
func findSkillSource() (string, error) {
	candidates := []string{}
	if dir := os.Getenv("FOCUSANY_SKILL_DIR"); dir != "" {
		candidates = append(candidates, dir)
	}
	addCandidates := func(base string) {
		for _, name := range skillSourceNames {
			candidates = append(candidates, filepath.Join(base, "skills", name))
		}
	}
	if cfg, err := internal.LoadClientConfig(); err == nil && cfg.DataRoot != "" {
		addCandidates(cfg.DataRoot)
	}
	if cwd, err := os.Getwd(); err == nil {
		addCandidates(cwd)
	}
	if exe, err := os.Executable(); err == nil {
		exeDir := filepath.Dir(exe)
		addCandidates(exeDir)
		addCandidates(filepath.Join(exeDir, ".."))
	}
	for _, candidate := range candidates {
		if info, err := os.Stat(filepath.Join(candidate, "SKILL.md")); err == nil && !info.IsDir() {
			abs, _ := filepath.Abs(candidate)
			return abs, nil
		}
	}
	return "", fmt.Errorf("skill package not found (looked for %v); set FOCUSANY_SKILL_DIR to its directory", skillSourceNames)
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
	Short: "Install the focusany-plugin skill into an AI coding tool",
	Long: "Copy the focusany-plugin skill package into a tool's skills directory:\n" +
		"  claude -> ~/.claude/skills/focusany-plugin\n" +
		"  cursor -> ~/.cursor/skills/focusany-plugin\n" +
		"  agents -> ~/.agents/skills/focusany-plugin\n" +
		"Use --dry-run to list what would be written, --print to print SKILL.md.",
	RunE: func(cmd *cobra.Command, args []string) error {
		src, err := findSkillSource()
		if err != nil {
			return err
		}
		if skillInstallPrint {
			data, err := os.ReadFile(filepath.Join(src, "SKILL.md"))
			if err != nil {
				return err
			}
			fmt.Print(string(data))
			return nil
		}
		files, err := listFiles(src)
		if err != nil {
			return err
		}
		dest, err := skillTargetDir(skillInstallTarget)
		if err != nil {
			return err
		}
		if skillInstallDryRun {
			fmt.Printf("source: %s\n", src)
			fmt.Printf("target: %s\n", dest)
			for _, file := range files {
				fmt.Println("  " + file)
			}
			return nil
		}
		if err := copyDir(src, dest); err != nil {
			return err
		}
		fmt.Printf("installed %s -> %s (%d files)\n", src, dest, len(files))
		return nil
	},
}

var skillUninstallCmd = &cobra.Command{
	Use:   "uninstall",
	Short: "Remove the focusany-plugin skill from a tool",
	RunE: func(cmd *cobra.Command, args []string) error {
		dest, err := skillTargetDir(skillInstallTarget)
		if err != nil {
			return err
		}
		if _, err := os.Stat(dest); os.IsNotExist(err) {
			fmt.Printf("not installed: %s\n", dest)
			return nil
		}
		if err := os.RemoveAll(dest); err != nil {
			return err
		}
		fmt.Printf("removed %s\n", dest)
		return nil
	},
}

var skillListCmd = &cobra.Command{
	Use:   "list",
	Short: "Show where the skill is installed",
	RunE: func(cmd *cobra.Command, args []string) error {
		for _, target := range []string{"claude", "cursor", "agents"} {
			dest, _ := skillTargetDir(target)
			status := "missing"
			if info, err := os.Stat(filepath.Join(dest, "SKILL.md")); err == nil && !info.IsDir() {
				status = "installed"
			}
			fmt.Printf("%-8s %-10s %s\n", target, status, dest)
		}
		return nil
	},
}

func init() {
	skillInstallCmd.Flags().StringVar(&skillInstallTarget, "target", "claude", "claude, cursor or agents")
	skillInstallCmd.Flags().BoolVar(&skillInstallDryRun, "dry-run", false, "list files without writing")
	skillInstallCmd.Flags().BoolVar(&skillInstallPrint, "print", false, "print SKILL.md")
	skillUninstallCmd.Flags().StringVar(&skillInstallTarget, "target", "claude", "claude, cursor or agents")

	skillCmd.AddCommand(skillListCmd)
	skillCmd.AddCommand(skillInstallCmd)
	skillCmd.AddCommand(skillUninstallCmd)
}
