package app.slipledger.android.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

data class DogPalette(
    val canvas: Color,
    val surface: Color,
    val border: Color,
    val borderSubtle: Color,
    val inkPrimary: Color,
    val inkSecondary: Color,
    val forest: Color,
    val forestDark: Color,
    val forestTint: Color,
    val forestText: Color,
    val expenseRed: Color,
    val expenseTint: Color,
    val incomeGreen: Color,
    val warningAmber: Color,
    val warningTint: Color,
    val warningBorder: Color
)

val DogLightPalette = DogPalette(
    canvas = Color(0xFFF8F6F1),
    surface = Color(0xFFFFFFFF),
    border = Color(0xFFE6E1D6),
    borderSubtle = Color(0xFFEFECE4),
    inkPrimary = Color(0xFF1C1917),
    inkSecondary = Color(0xFF666057),
    forest = Color(0xFF166534),
    forestDark = Color(0xFF14532D),
    forestTint = Color(0xFFECF7EE),
    forestText = Color(0xFF166534),
    expenseRed = Color(0xFFB91C1C),
    expenseTint = Color(0xFFFDF2F2),
    incomeGreen = Color(0xFF15803D),
    warningAmber = Color(0xFF92400E),
    warningTint = Color(0xFFFFFBEB),
    warningBorder = Color(0xFFFDE68A)
)

val DogDarkPalette = DogPalette(
    canvas = Color(0xFF151412),
    surface = Color(0xFF1F1D1A),
    border = Color(0xFF332F2A),
    borderSubtle = Color(0xFF292622),
    inkPrimary = Color(0xFFF5F2EB),
    inkSecondary = Color(0xFFADA69A),
    forest = Color(0xFF166534),
    forestDark = Color(0xFF86EFAC),
    forestTint = Color(0xFF142B1D),
    forestText = Color(0xFF4ADE80),
    expenseRed = Color(0xFFF87171),
    expenseTint = Color(0xFF2D1617),
    incomeGreen = Color(0xFF4ADE80),
    warningAmber = Color(0xFFFCD34D),
    warningTint = Color(0xFF2B2111),
    warningBorder = Color(0xFF78350F)
)

val LocalDogColors = staticCompositionLocalOf { DogLightPalette }

// Backwards-compatible alias for static references if needed
object SlipColors {
    val Canvas = DogLightPalette.canvas
    val Surface = DogLightPalette.surface
    val Border = DogLightPalette.border
    val BorderSubtle = DogLightPalette.borderSubtle
    val InkPrimary = DogLightPalette.inkPrimary
    val InkSecondary = DogLightPalette.inkSecondary
    val Forest = DogLightPalette.forest
    val ForestDark = DogLightPalette.forestDark
    val ForestTint = DogLightPalette.forestTint
    val ExpenseRed = DogLightPalette.expenseRed
    val IncomeGreen = DogLightPalette.incomeGreen
    val WarningAmber = DogLightPalette.warningAmber
    val WarningTint = DogLightPalette.warningTint
}

@Composable
fun SlipLedgerTheme(
    darkTheme: Boolean = false,
    content: @Composable () -> Unit
) {
    val palette = if (darkTheme) DogDarkPalette else DogLightPalette
    val scheme = if (darkTheme) {
        darkColorScheme(
            primary = palette.forest,
            onPrimary = Color.White,
            primaryContainer = palette.forestTint,
            onPrimaryContainer = palette.forestDark,
            background = palette.canvas,
            onBackground = palette.inkPrimary,
            surface = palette.surface,
            onSurface = palette.inkPrimary,
            outline = palette.border,
            error = palette.expenseRed,
            onError = Color.White
        )
    } else {
        lightColorScheme(
            primary = palette.forest,
            onPrimary = Color.White,
            primaryContainer = palette.forestTint,
            onPrimaryContainer = palette.forestDark,
            background = palette.canvas,
            onBackground = palette.inkPrimary,
            surface = palette.surface,
            onSurface = palette.inkPrimary,
            outline = palette.border,
            error = palette.expenseRed,
            onError = Color.White
        )
    }

    val typography = Typography(
        titleLarge = TextStyle(
            fontWeight = FontWeight.Bold,
            fontSize = 18.sp,
            lineHeight = 24.sp,
            color = palette.inkPrimary
        ),
        titleMedium = TextStyle(
            fontWeight = FontWeight.SemiBold,
            fontSize = 15.sp,
            lineHeight = 20.sp,
            color = palette.inkPrimary
        ),
        bodyMedium = TextStyle(
            fontWeight = FontWeight.Normal,
            fontSize = 14.sp,
            lineHeight = 20.sp,
            color = palette.inkPrimary
        ),
        bodySmall = TextStyle(
            fontWeight = FontWeight.Normal,
            fontSize = 12.sp,
            lineHeight = 17.sp,
            color = palette.inkSecondary
        )
    )

    CompositionLocalProvider(LocalDogColors provides palette) {
        MaterialTheme(
            colorScheme = scheme,
            typography = typography,
            content = content
        )
    }
}
