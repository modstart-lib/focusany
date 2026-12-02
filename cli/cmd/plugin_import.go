package cmd

import (
	"fmt"
	"net/url"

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
		"directories, ZIP files and http(s) URLs.",
	Args: cobra.ExactArgs(1),
	RunE: func(cmd *cobra.Command, args []string) error {
		body := map[string]any{
			"path":    args[0],
			"install": !pluginImportNoInstall,
			"open":    !pluginImportNoOpen,
		}
		if pluginImportTitle != "" {
			body["title"] = pluginImportTitle
		}
		return pluginImportRequest("POST", "/api/plugin/import", body)
	},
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
