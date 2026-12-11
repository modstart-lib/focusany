package cmd

import (
	"fmt"
	"net/url"
	"strings"

	"focusany-cli/internal"

	"github.com/spf13/cobra"
)

var (
	pluginImportTitle     string
	pluginImportNoInstall bool
	pluginImportNoOpen    bool
)

func pluginImportRequest(method, path string, body map[string]any) error {
	cfg, err := internal.LoadAuthConfig()
	if err != nil {
		return err
	}
	var payload any
	if body != nil {
		payload = body
	}
	result, err := internal.DoRequest(cfg, method, path, payload)
	if err != nil {
		return err
	}
	if code, _ := result["code"].(float64); code != 0 {
		if msg, ok := result["msg"].(string); ok && msg != "" {
			return fmt.Errorf("%s", msg)
		}
		return fmt.Errorf("request failed")
	}
	return internal.PrintJSON(result["data"])
}

var pluginImportCmd = &cobra.Command{
	Use:   "import <path>",
	Short: "Import an AI-made HTML or built directory as a plugin",
	Long: "Copy an AI-made HTML file or built front-end directory into FocusAny's " +
		"plugin directory, generate config.json / content.md / release.md and " +
		"install it as a normal directory plugin. Supports local HTML, built " +
		"directories, ZIP files and http(s) URLs.\n\n" +
		"Local paths are resolved against the current shell directory; absolute " +
		"paths and http(s) URLs are used as-is.\n\n" +
		"Examples:\n" +
		"  focusany plugin import ./dist\n" +
		"  focusany plugin import ~/demo/pkg.zip --title \"导入测试\"\n" +
		"  focusany plugin import https://example.com/pkg.zip --no-open",
	Args: cobra.ExactArgs(1),
	RunE: func(cmd *cobra.Command, args []string) error {
		target, err := resolveImportTarget(args[0])
		if err != nil {
			return err
		}
		body := map[string]any{
			"path":    target,
			"install": !pluginImportNoInstall,
			"open":    !pluginImportNoOpen,
		}
		if pluginImportTitle != "" {
			body["title"] = pluginImportTitle
		}
		return pluginImportRequest("POST", "/api/plugin/import", body)
	},
}

// resolveImportTarget turns a local path into an absolute one. The desktop app
// resolves relative paths against its own working directory (which is the
// app's install dir, not the shell's), so a relative path must be made absolute
// here — the same rule `plugin context` / `plugin install` follow. http(s) URLs
// are remote sources and are passed through untouched.
func resolveImportTarget(target string) (string, error) {
	if strings.HasPrefix(target, "http://") || strings.HasPrefix(target, "https://") {
		return target, nil
	}
	return internal.AbsPath(target)
}

var pluginContextCmd = &cobra.Command{
	Use:   "context <path>",
	Short: "Print the structure summary of an importable source",
	Args:  cobra.ExactArgs(1),
	RunE: func(cmd *cobra.Command, args []string) error {
		abs, err := internal.AbsPath(args[0])
		if err != nil {
			return err
		}
		return pluginImportRequest("GET", "/api/plugin/context?path="+url.QueryEscape(abs), nil)
	},
}

func init() {
	pluginImportCmd.Flags().StringVar(&pluginImportTitle, "title", "", "display title")
	pluginImportCmd.Flags().BoolVar(&pluginImportNoInstall, "no-install", false, "generate files only, do not install")
	pluginImportCmd.Flags().BoolVar(&pluginImportNoOpen, "no-open", false, "do not open after install")

	pluginCmd.AddCommand(pluginImportCmd)
	pluginCmd.AddCommand(pluginContextCmd)
}
