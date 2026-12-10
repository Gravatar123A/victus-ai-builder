package com.victus.builder.plugin;

import net.kyori.adventure.text.Component;
import net.kyori.adventure.text.event.ClickEvent;
import net.kyori.adventure.text.event.HoverEvent;
import net.kyori.adventure.text.format.NamedTextColor;
import net.kyori.adventure.text.format.TextDecoration;

/**
 * Message building. Untrusted text (player prompts, model output) always goes through
 * {@link Component#text(String)} so it is rendered literally and can never inject Adventure tags or
 * click commands. Only fixed literals from the plugin use colours/buttons.
 */
public final class Text {

    private Text() {
    }

    public static Component prefix() {
        return Component.text("Victus", NamedTextColor.LIGHT_PURPLE).decorate(TextDecoration.BOLD)
                .append(Component.text(" AI ", NamedTextColor.WHITE).decorate(TextDecoration.BOLD))
                .append(Component.text("» ", NamedTextColor.DARK_GRAY));
    }

    public static Component info(String plain) {
        return prefix().append(Component.text(plain, NamedTextColor.GRAY));
    }

    public static Component success(String plain) {
        return prefix().append(Component.text(plain, NamedTextColor.GREEN));
    }

    public static Component warn(String plain) {
        return prefix().append(Component.text(plain, NamedTextColor.GOLD));
    }

    public static Component error(String plain) {
        return prefix().append(Component.text(plain, NamedTextColor.RED));
    }

    /** Untrusted text, rendered literally with no formatting. */
    public static Component raw(String plain) {
        return Component.text(plain == null ? "" : plain);
    }

    /** A clickable chat button that runs a command; the label is plugin-authored. */
    public static Component button(String label, NamedTextColor color, String command, String hover) {
        return Component.text("[" + label + "]", color).decorate(TextDecoration.BOLD)
                .clickEvent(ClickEvent.runCommand(command))
                .hoverEvent(HoverEvent.showText(Component.text(hover, NamedTextColor.GRAY)));
    }
}
