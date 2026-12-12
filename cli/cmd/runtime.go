package cmd

import (
	"fmt"
	"net/url"
	"sort"
	"time"

	"focusany-cli/internal"

	"github.com/spf13/cobra"
)

var runtimeCmd = &cobra.Command{
	Use:   "runtime",
	Short: "Manage runtime dependencies (ffmpeg, python ...)",
	Long: "Runtime dependencies are shared binaries installed under the FocusAny data " +
		"directory (runtimes/<name>/<version>/<os>-<arch>). Plugins declare them in " +
		"config.json; `runtime install` installs one explicitly (no confirm dialog).",
}

func runtimeSize(bytes float64) string {
	if bytes <= 0 {
		return "-"
	}
	mb := bytes / 1024 / 1024
	if mb >= 1024 {
		return fmt.Sprintf("%.1f GB", mb/1024)
	}
	return fmt.Sprintf("%.0f MB", mb)
}

var runtimeListCmd = &cobra.Command{
	Use:   "list",
	Short: "List installed runtime dependencies",
	RunE: func(cmd *cobra.Command, args []string) error {
		cfg, err := internal.LoadAuthConfig()
		if err != nil {
			return err
		}
		result, err := internal.DoRequest(cfg, "GET", "/api/runtime/list", nil)
		if err != nil {
			return err
		}
		if code, _ := result["code"].(float64); code != 0 {
			return fmt.Errorf("list failed: %v", result["msg"])
		}
		data, _ := result["data"].(map[string]any)
		list, _ := data["list"].([]any)
		if len(list) == 0 {
			fmt.Println("no runtime installed")
			return nil
		}
		rows := make([][5]string, 0, len(list))
		for _, item := range list {
			m, _ := item.(map[string]any)
			if m == nil {
				continue
			}
			name, _ := m["name"].(string)
			version, _ := m["version"].(string)
			platform := fmt.Sprintf("%v-%v", m["platform"], m["arch"])
			size, _ := m["size"].(float64)
			installedAt, _ := m["installedAt"].(float64)
			rows = append(rows, [5]string{name, version, platform, runtimeSize(size), formatTime(installedAt)})
		}
		sort.Slice(rows, func(i, j int) bool {
			if rows[i][0] != rows[j][0] {
				return rows[i][0] < rows[j][0]
			}
			return rows[i][1] < rows[j][1]
		})
		fmt.Printf("%-10s %-12s %-14s %-10s %s\n", "NAME", "VERSION", "PLATFORM", "SIZE", "INSTALLED")
		for _, row := range rows {
			fmt.Printf("%-10s %-12s %-14s %-10s %s\n", row[0], row[1], row[2], row[3], row[4])
		}
		return nil
	},
}

var runtimeInstallForce bool

var runtimeInstallCmd = &cobra.Command{
	Use:   "install <name>[@version]",
	Short: "Download, verify and install a runtime (e.g. ffmpeg, python@3.11)",
	Long: "Install a runtime from the built-in registry: downloads from mirrors, checks " +
		"sha256/size, extracts, runs the binary to verify it, then commits atomically. " +
		"An already installed version is left untouched unless --force is given.\n\n" +
		"Examples:\n" +
		"  focusany runtime install ffmpeg\n" +
		"  focusany runtime install python@3.11\n" +
		"  focusany runtime install python@3.12.16 --force",
	Args: cobra.ExactArgs(1),
	RunE: func(cmd *cobra.Command, args []string) error {
		cfg, err := internal.LoadAuthConfig()
		if err != nil {
			return err
		}
		spec := args[0]
		fmt.Printf("installing %s ...\n", spec)
		result, err := internal.DoRequest(cfg, "POST", "/api/runtime/install", map[string]any{
			"spec":  spec,
			"force": runtimeInstallForce,
		})
		if err != nil {
			return err
		}
		if code, _ := result["code"].(float64); code != 0 {
			return fmt.Errorf("install failed: %v", result["msg"])
		}
		data, _ := result["data"].(map[string]any)
		return printRuntimeInfo(data)
	},
}

var runtimeRemoveCmd = &cobra.Command{
	Use:   "remove <name>[@version]",
	Short: "Remove an installed runtime (all versions when version is omitted)",
	Args:  cobra.ExactArgs(1),
	RunE: func(cmd *cobra.Command, args []string) error {
		cfg, err := internal.LoadAuthConfig()
		if err != nil {
			return err
		}
		spec := args[0]
		result, err := internal.DoRequest(cfg, "POST", "/api/runtime/remove", map[string]any{"spec": spec})
		if err != nil {
			return err
		}
		if code, _ := result["code"].(float64); code != 0 {
			return fmt.Errorf("remove failed: %v", result["msg"])
		}
		data, _ := result["data"].(map[string]any)
		removed, _ := data["removed"].([]any)
		if len(removed) == 0 {
			fmt.Printf("nothing removed: %s\n", spec)
			return nil
		}
		for _, dir := range removed {
			fmt.Printf("removed: %v\n", dir)
		}
		return nil
	},
}

var runtimeInfoCmd = &cobra.Command{
	Use:   "info <name>",
	Short: "Show registry and install details of a runtime",
	Args:  cobra.ExactArgs(1),
	RunE: func(cmd *cobra.Command, args []string) error {
		cfg, err := internal.LoadAuthConfig()
		if err != nil {
			return err
		}
		name := url.QueryEscape(args[0])
		result, err := internal.DoRequest(cfg, "GET", "/api/runtime/info?name="+name, nil)
		if err != nil {
			return err
		}
		if code, _ := result["code"].(float64); code != 0 {
			return fmt.Errorf("info failed: %v", result["msg"])
		}
		return internal.PrintJSON(result["data"])
	},
}

func printRuntimeInfo(data map[string]any) error {
	if data == nil {
		return fmt.Errorf("empty response")
	}
	name, _ := data["name"].(string)
	version, _ := data["version"].(string)
	root, _ := data["root"].(string)
	fmt.Printf("installed: %s %s\n", name, version)
	fmt.Printf("dir:       %s\n", root)
	if bins, ok := data["bins"].(map[string]any); ok {
		names := make([]string, 0, len(bins))
		for binName := range bins {
			names = append(names, binName)
		}
		sort.Strings(names)
		for _, binName := range names {
			fmt.Printf("bin:       %-8s %v\n", binName, bins[binName])
		}
	}
	if versions, ok := data["binsVersion"].(map[string]any); ok {
		names := make([]string, 0, len(versions))
		for binName := range versions {
			names = append(names, binName)
		}
		sort.Strings(names)
		for _, binName := range names {
			fmt.Printf("verify:    %-8s %v\n", binName, versions[binName])
		}
	}
	// 实际使用的下载通道（ghfast.top / github / npmmirror …）
	if channels, ok := data["channels"].([]any); ok {
		for _, channel := range channels {
			fmt.Printf("source:    %v\n", channel)
		}
	}
	return nil
}

func init() {
	runtimeInstallCmd.Flags().BoolVar(&runtimeInstallForce, "force", false, "reinstall even when the version is already installed (repair)")
	runtimeCmd.AddCommand(runtimeListCmd)
	runtimeCmd.AddCommand(runtimeInstallCmd)
	runtimeCmd.AddCommand(runtimeRemoveCmd)
	runtimeCmd.AddCommand(runtimeInfoCmd)
	rootCmd.AddCommand(runtimeCmd)
}

// formatTime renders a millisecond timestamp as local date-time (empty for 0).
func formatTime(ms float64) string {
	if ms <= 0 {
		return "-"
	}
	return time.UnixMilli(int64(ms)).Format("2006-01-02 15:04:05")
}
