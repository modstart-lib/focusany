package cmd

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"regexp"
	"sort"
	"strings"

	"focusany-cli/internal"

	"github.com/spf13/cobra"
)

// FocusAny's built-in MCP server speaks JSON-RPC 2.0 over HTTP POST at
// http://127.0.0.1:61000/mcp. Tool names are "<PluginName>-<tool.name>",
// e.g. "BentoSlides-bento.new_deck". No auth token is required on this port.

const mcpEndpoint = "http://127.0.0.1:61000/mcp"

var mcpCmd = &cobra.Command{
	Use:   "mcp",
	Short: "Talk to the local FocusAny MCP server (list / call plugin tools)",
	Args:  cobra.NoArgs,
	RunE: func(cmd *cobra.Command, args []string) error {
		return cmd.Help()
	},
}

func mcpRPC(method string, params map[string]any, id int) (map[string]any, error) {
	body := map[string]any{
		"jsonrpc": "2.0",
		"id":      id,
		"method":  method,
		"params":  params,
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return nil, err
	}
	resp, err := http.Post(mcpEndpoint, "application/json", bytes.NewReader(raw))
	if err != nil {
		return nil, fmt.Errorf("MCP server unreachable at %s (is FocusAny running?): %w", mcpEndpoint, err)
	}
	defer resp.Body.Close()
	respBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	var result map[string]any
	if err := json.Unmarshal(respBytes, &result); err != nil {
		return nil, fmt.Errorf("invalid MCP response: %s", string(respBytes))
	}
	return result, nil
}

var mcpToolsCmd = &cobra.Command{
	Use:   "tools",
	Short: "List all MCP tools exposed by installed plugins",
	Long: "List the MCP tools of installed plugins. A tool is shown by its full\n" +
		"name <pluginName>-<toolName>; when calling it, split the two parts:\n" +
		"  focusany mcp call <pluginName> <toolName> [jsonArgs]",
	RunE: func(cmd *cobra.Command, args []string) error {
		result, err := mcpRPC("tools/list", map[string]any{}, 1)
		if err != nil {
			return err
		}
		if errMsg, ok := result["error"].(map[string]any); ok {
			return fmt.Errorf("MCP error: %v", errMsg["message"])
		}
		if err := internal.PrintJSON(result["result"]); err != nil {
			return err
		}
		// hint on stderr so stdout stays valid JSON for scripts
		fmt.Fprintln(os.Stderr, "hint: tool names are '<pluginName>-<toolName>'; call with: focusany mcp call <pluginName> <toolName> [jsonArgs]")
		return nil
	},
}

// mcpToolNameRe is what the desktop accepts as a tool name part: it must not
// carry JSON or shell noise, or the host ends up looking up a non-existent
// "mcpTool.<name>" key and logging a BackendKeyNotFound ERROR.
var mcpToolNameRe = regexp.MustCompile(`^[A-Za-z0-9_.:-]+$`)

const mcpCallUsage = "usage: focusany mcp call <pluginName> <toolName> [jsonArgs]\n" +
	"example: focusany mcp call BentoSlides bento.new_deck '{\"title\":\"demo\"}'"

// validateMcpCallArgs checks the two positional args before anything is sent to
// the host, so a wrong call shape gets a usage message instead of a host-side
// BackendKeyNotFound / MCP.Tool.NoResult ERROR pair in the plugin log.
func validateMcpCallArgs(pluginName, toolName string) error {
	if !mcpToolNameRe.MatchString(pluginName) {
		return fmt.Errorf("invalid plugin name %q (no spaces, quotes or JSON)\n%s", pluginName, mcpCallUsage)
	}
	if !mcpToolNameRe.MatchString(toolName) {
		return fmt.Errorf("invalid tool name %q — the tool name must be a single token, the JSON arguments go in the third argument\n%s", toolName, mcpCallUsage)
	}
	return nil
}

// splitToolDisplayName explains the usual wrong call: the full
// "<pluginName>-<toolName>" display name passed as the plugin name.
func splitToolDisplayName(pluginName string, installed map[string]bool) (string, string, bool) {
	if installed[pluginName] {
		return "", "", false
	}
	i := strings.Index(pluginName, "-")
	if i <= 0 || i == len(pluginName)-1 {
		return "", "", false
	}
	plugin, tool := pluginName[:i], pluginName[i+1:]
	if !installed[plugin] {
		return "", "", false
	}
	return plugin, tool, true
}

// mcpToolCandidates returns the tool names of one plugin ("<plugin>-<tool>").
func mcpToolCandidates(tools []string, pluginName string) []string {
	var mine []string
	prefix := pluginName + "-"
	for _, t := range tools {
		if strings.HasPrefix(t, prefix) {
			mine = append(mine, t)
		}
	}
	sort.Strings(mine)
	return mine
}

var mcpCallCmd = &cobra.Command{
	Use:   "call <pluginName> <toolName> [jsonArgs]",
	Short: "Call a plugin's MCP tool",
	Long: "Call a plugin's MCP tool. jsonArgs is optional; when omitted an empty " +
		"object is passed. The plugin name and the tool name are two separate " +
		"arguments — the '<pluginName>-<toolName>' form from `focusany mcp tools` " +
		"is only the display name.\n\n" +
		"Examples:\n" +
		"  focusany mcp call BentoSlides bento.new_deck '{\"title\":\"demo\"}'\n" +
		"  focusany mcp call FileSearch filesearch.search '{\"query\":\"budget\"}'",
	Args: cobra.RangeArgs(2, 3),
	RunE: func(cmd *cobra.Command, args []string) error {
		pluginName := args[0]
		toolName := args[1]
		if err := validateMcpCallArgs(pluginName, toolName); err != nil {
			return err
		}
		params := map[string]any{}
		if len(args) == 3 && args[2] != "" {
			if err := json.Unmarshal([]byte(args[2]), &params); err != nil {
				return fmt.Errorf("jsonArgs is not valid JSON: %w\n%s", err, mcpCallUsage)
			}
		}
		// check the plugin exists and the tool is one it exposes, so a typo never
		// reaches the host (which would only answer "No result from tool")
		if cfg, err := internal.LoadAuthConfig(); err == nil {
			if names, err := installedPluginNames(cfg); err == nil {
				if !names[pluginName] {
					if plugin, tool, ok := splitToolDisplayName(pluginName, names); ok {
						return fmt.Errorf("plugin name %q looks like '<pluginName>-<toolName>'\n%s\ncall it as: focusany mcp call %s %s ...", pluginName, mcpCallUsage, plugin, tool)
					}
					return fmt.Errorf("plugin %q is not installed\n%s\nrun 'focusany mcp tools' to list available tools", pluginName, mcpCallUsage)
				}
			}
		}
		name := pluginName + "-" + toolName
		if tools, err := listMcpTools(); err == nil && len(tools) > 0 && !containsString(tools, name) {
			mine := mcpToolCandidates(tools, pluginName)
			if len(mine) == 0 {
				return fmt.Errorf("plugin %q exposes no MCP tool %q\n%s", pluginName, toolName, mcpCallUsage)
			}
			return fmt.Errorf("plugin %q has no MCP tool %q; available: %s\n%s",
				pluginName, toolName, strings.Join(mine, ", "), mcpCallUsage)
		}
		result, err := mcpRPC("tools/call", map[string]any{"name": name, "arguments": params}, 1)
		if err != nil {
			return err
		}
		if errMsg, ok := result["error"].(map[string]any); ok {
			return fmt.Errorf("MCP tool error: %v", errMsg["message"])
		}
		return internal.PrintJSON(result["result"])
	},
}

func containsString(list []string, want string) bool {
	for _, it := range list {
		if it == want {
			return true
		}
	}
	return false
}

func init() {
	mcpCmd.AddCommand(mcpToolsCmd)
	mcpCmd.AddCommand(mcpCallCmd)
}
