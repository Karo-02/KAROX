import 'package:flutter/material.dart';

class KaroxPalette extends ThemeExtension<KaroxPalette> {
  final Color board;
  final Color win;
  final Color panel;
  final Color panel2;
  final Color panel3;
  final Color line;
  final Color line2;
  final Color text;
  final Color text2;
  final Color muted;
  final Color accent;
  final Color primaryBg;
  final Color primaryHover;
  final Color primaryTint;
  final Color ok;
  final Color okTint;
  final Color warn;
  final Color warnTint;
  final Color err;
  final Color errTint;
  final Color track;
  final Color hover;
  final Color active;
  final Color selected;

  const KaroxPalette({
    required this.board,
    required this.win,
    required this.panel,
    required this.panel2,
    required this.panel3,
    required this.line,
    required this.line2,
    required this.text,
    required this.text2,
    required this.muted,
    required this.accent,
    required this.primaryBg,
    required this.primaryHover,
    required this.primaryTint,
    required this.ok,
    required this.okTint,
    required this.warn,
    required this.warnTint,
    required this.err,
    required this.errTint,
    required this.track,
    required this.hover,
    required this.active,
    required this.selected,
  });

  static const dark = KaroxPalette(
    board: Color(0xFF0E0F11),
    win: Color(0xFF16171A),
    panel: Color(0xFF1E2024),
    panel2: Color(0xFF272A30),
    panel3: Color(0xFF31353D),
    line: Color(0x12FFFFFF),
    line2: Color(0x1FFFFFFF),
    text: Color(0xFFEEEFF2),
    text2: Color(0xFFB1B4BC),
    muted: Color(0xFF7D818B),
    accent: Color(0xFF5B95FF),
    primaryBg: Color(0xFF2E6BEA),
    primaryHover: Color(0xFF3A76F5),
    primaryTint: Color(0x265B95FF),
    ok: Color(0xFF3DD68C),
    okTint: Color(0x1F3DD68C),
    warn: Color(0xFFF2B04A),
    warnTint: Color(0x21F2B04A),
    err: Color(0xFFFF7A7A),
    errTint: Color(0x21FF7A7A),
    track: Color(0x17FFFFFF),
    hover: Color(0x0DFFFFFF),
    active: Color(0x17FFFFFF),
    selected: Color(0x265B95FF),
  );

  static const light = KaroxPalette(
    board: Color(0xFFECEDF0),
    win: Color(0xFFF5F6F8),
    panel: Color(0xFFFFFFFF),
    panel2: Color(0xFFF2F3F6),
    panel3: Color(0xFFE7E9EE),
    line: Color(0x120B0E14),
    line2: Color(0x1F0B0E14),
    text: Color(0xFF13151A),
    text2: Color(0xFF474C57),
    muted: Color(0xFF787E8A),
    accent: Color(0xFF1B5FE0),
    primaryBg: Color(0xFF1B5FE0),
    primaryHover: Color(0xFF1553CB),
    primaryTint: Color(0x1A1B5FE0),
    ok: Color(0xFF168A52),
    okTint: Color(0x1A168A52),
    warn: Color(0xFFB87008),
    warnTint: Color(0x1FB87008),
    err: Color(0xFFC93434),
    errTint: Color(0x1AC93434),
    track: Color(0x170B0E14),
    hover: Color(0x0B0B0E14),
    active: Color(0x120B0E14),
    selected: Color(0x1A1B5FE0),
  );

  @override
  KaroxPalette copyWith({
    Color? board,
    Color? win,
    Color? panel,
    Color? panel2,
    Color? panel3,
    Color? line,
    Color? line2,
    Color? text,
    Color? text2,
    Color? muted,
    Color? accent,
    Color? primaryBg,
    Color? primaryHover,
    Color? primaryTint,
    Color? ok,
    Color? okTint,
    Color? warn,
    Color? warnTint,
    Color? err,
    Color? errTint,
    Color? track,
    Color? hover,
    Color? active,
    Color? selected,
  }) {
    return KaroxPalette(
      board: board ?? this.board,
      win: win ?? this.win,
      panel: panel ?? this.panel,
      panel2: panel2 ?? this.panel2,
      panel3: panel3 ?? this.panel3,
      line: line ?? this.line,
      line2: line2 ?? this.line2,
      text: text ?? this.text,
      text2: text2 ?? this.text2,
      muted: muted ?? this.muted,
      accent: accent ?? this.accent,
      primaryBg: primaryBg ?? this.primaryBg,
      primaryHover: primaryHover ?? this.primaryHover,
      primaryTint: primaryTint ?? this.primaryTint,
      ok: ok ?? this.ok,
      okTint: okTint ?? this.okTint,
      warn: warn ?? this.warn,
      warnTint: warnTint ?? this.warnTint,
      err: err ?? this.err,
      errTint: errTint ?? this.errTint,
      track: track ?? this.track,
      hover: hover ?? this.hover,
      active: active ?? this.active,
      selected: selected ?? this.selected,
    );
  }

  @override
  KaroxPalette lerp(ThemeExtension<KaroxPalette>? other, double t) {
    if (other is! KaroxPalette) return this;
    return KaroxPalette(
      board: Color.lerp(board, other.board, t)!,
      win: Color.lerp(win, other.win, t)!,
      panel: Color.lerp(panel, other.panel, t)!,
      panel2: Color.lerp(panel2, other.panel2, t)!,
      panel3: Color.lerp(panel3, other.panel3, t)!,
      line: Color.lerp(line, other.line, t)!,
      line2: Color.lerp(line2, other.line2, t)!,
      text: Color.lerp(text, other.text, t)!,
      text2: Color.lerp(text2, other.text2, t)!,
      muted: Color.lerp(muted, other.muted, t)!,
      accent: Color.lerp(accent, other.accent, t)!,
      primaryBg: Color.lerp(primaryBg, other.primaryBg, t)!,
      primaryHover: Color.lerp(primaryHover, other.primaryHover, t)!,
      primaryTint: Color.lerp(primaryTint, other.primaryTint, t)!,
      ok: Color.lerp(ok, other.ok, t)!,
      okTint: Color.lerp(okTint, other.okTint, t)!,
      warn: Color.lerp(warn, other.warn, t)!,
      warnTint: Color.lerp(warnTint, other.warnTint, t)!,
      err: Color.lerp(err, other.err, t)!,
      errTint: Color.lerp(errTint, other.errTint, t)!,
      track: Color.lerp(track, other.track, t)!,
      hover: Color.lerp(hover, other.hover, t)!,
      active: Color.lerp(active, other.active, t)!,
      selected: Color.lerp(selected, other.selected, t)!,
    );
  }
}

extension KaroxPaletteContext on BuildContext {
  KaroxPalette get kx =>
      Theme.of(this).extension<KaroxPalette>() ?? KaroxPalette.dark;
}

class KaroxTheme {
  static ThemeData build(Brightness brightness) {
    final p = brightness == Brightness.dark ? KaroxPalette.dark : KaroxPalette.light;
    return ThemeData(
      useMaterial3: true,
      brightness: brightness,
      scaffoldBackgroundColor: p.win,
      colorScheme: ColorScheme(
        brightness: brightness,
        primary: p.primaryBg,
        onPrimary: Colors.white,
        secondary: p.accent,
        onSecondary: Colors.white,
        error: p.err,
        onError: Colors.white,
        surface: p.panel,
        onSurface: p.text,
      ),
      dividerColor: p.line,
      cardColor: p.panel,
      dialogTheme: DialogThemeData(
        backgroundColor: p.panel,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(16),
          side: BorderSide(color: p.line2),
        ),
      ),
      popupMenuTheme: PopupMenuThemeData(
        color: p.panel2,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(10),
          side: BorderSide(color: p.line2),
        ),
      ),
      extensions: [p],
    );
  }

  static ThemeData get darkTheme => build(Brightness.dark);
  static ThemeData get lightTheme => build(Brightness.light);
}
