package app.picplease.app

import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.picplease.core.AppConfig
import app.picplease.helper.HelperFlow
import app.picplease.helper.HelperWording
import app.picplease.helper.HelperState
import app.picplease.requester.RequesterFlow
import app.picplease.requester.RequesterState
import kotlinx.coroutines.launch

@Composable
fun PicPleaseTheme(content: @Composable () -> Unit) {
    val context = LocalContext.current
    val dark = isSystemInDarkTheme()
    val colors = when {
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ->
            if (dark) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        dark -> darkColorScheme()
        else -> lightColorScheme()
    }
    MaterialTheme(colorScheme = colors) {
        Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background, content = content)
    }
}

/** Home while both roles are idle, otherwise the flow of the active role (`RootRouter`: the helper wins). */
@Composable
fun RootView(container: AppContainer) {
    val requesterState by container.requester.state.collectAsStateWithLifecycle()
    val helperState by container.helper.state.collectAsStateWithLifecycle()
    val notice by container.shell.notice.collectAsStateWithLifecycle()
    notice?.let { text ->
        AlertDialog(
            onDismissRequest = container.shell::dismissNotice,
            text = { Text(text) },
            confirmButton = { TextButton(onClick = container.shell::dismissNotice) { Text(HelperWording.OK) } },
        )
    }
    Column(Modifier.fillMaxSize().safeDrawingPadding()) {
        when {
            helperState != HelperState.Idle -> HelperFlow(
                store = container.helper,
                scanner = container.scanner,
                camera = container.camera,
                makeCamera = container::makeCamera,
                scope = container.scope,
            )
            requesterState != RequesterState.Idle ->
                RequesterFlow(container.requester, container.gallery, container.scope)
            else -> HomeScreen(
                environment = container.config.environment,
                ask = { container.scope.launch { container.requester.startAsking() } },
                help = container.helper::startHelping,
            )
        }
    }
}

@Composable
fun HomeScreen(environment: AppConfig.Environment, ask: () -> Unit, help: () -> Unit) {
    Column(
        Modifier.fillMaxSize().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Spacer(Modifier.weight(1f))
        Text("PicPlease", style = MaterialTheme.typography.displaySmall, fontWeight = FontWeight.Bold)
        Spacer(Modifier.weight(1f))
        Button(onClick = ask, modifier = Modifier.fillMaxWidth()) {
            Text("Ask someone nearby", Modifier.padding(vertical = 8.dp))
        }
        OutlinedButton(onClick = help, modifier = Modifier.fillMaxWidth()) {
            Text("Help someone", Modifier.padding(vertical = 8.dp))
        }
        if (environment != AppConfig.Environment.RELEASE) {
            Text(environment.name.lowercase(), style = MaterialTheme.typography.bodySmall)
        }
    }
}
