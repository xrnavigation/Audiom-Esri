---
title: Audiom Maps - ESRI Experience Builder
---

# 🗺️ Audiom Maps - ESRI Experience Builder

<iframe width="900" height="506" src="https://www.youtube.com/embed/g26lc8rVu4g" frameborder="0" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>

This page provides a list of different maps made using the Audiom widget for ESRI Experience Builder.

- [Map of the ESRI Building](./samples/esri-building/)
- [Census of Hawaii](./samples/census/)

## 🏗️ Supported Experience Builder Builds

Please ensure that you select the manifest file appropriate to your version of ArcGIS Experience Builder in ArcGIS Enterprise. [Here is a link to the version matrix provided by Esri.](https://developers.arcgis.com/experience-builder/guide/release-versions/)
The Audiom widget is packaged for the following ArcGIS Experience Builder versions. **Bold** is the build that shipped with that Enterprise release. A second link on the same row is a later developer edition with no Enterprise release of its own.

| ArcGIS Enterprise | Build manifest | Download |
| :--- | :--- | :--- |
| 12.1 | [Experience Builder 1.21 build manifest](./builder-versions/1.21/audiom/manifest.json)<br>**[Experience Builder 1.20 build manifest](./builder-versions/1.20/audiom/manifest.json)** | [1.21 zip](./builder-versions/1.21/audiom-exb-1.21.zip)<br>**[1.20 zip](./builder-versions/1.20/audiom-exb-1.20.zip)** |
| 12.0 | [Experience Builder 1.19 build manifest](./builder-versions/1.19/audiom/manifest.json)<br>**[Experience Builder 1.18 build manifest](./builder-versions/1.18/audiom/manifest.json)** | [1.19 zip](./builder-versions/1.19/audiom-exb-1.19.zip)<br>**[1.18 zip](./builder-versions/1.18/audiom-exb-1.18.zip)** |
| 11.5 | **[Experience Builder 1.17 build manifest](./builder-versions/1.17/audiom/manifest.json)** | **[1.17 zip](./builder-versions/1.17/audiom-exb-1.17.zip)** |
| 11.4 | [Experience Builder 1.16 build manifest](./builder-versions/1.16/audiom/manifest.json)<br>**[Experience Builder 1.15 build manifest](./builder-versions/1.15/audiom/manifest.json)** | [1.16 zip](./builder-versions/1.16/audiom-exb-1.16.zip)<br>**[1.15 zip](./builder-versions/1.15/audiom-exb-1.15.zip)** |
| 11.3 | **[Experience Builder 1.14 build manifest](./builder-versions/1.14/audiom/manifest.json)** | **[1.14 zip](./builder-versions/1.14/audiom-exb-1.14.zip)** |
| 11.2 | [Experience Builder 1.13 build manifest](./builder-versions/1.13/audiom/manifest.json)<br>**[Experience Builder 1.12 build manifest](./builder-versions/1.12/audiom/manifest.json)** | [1.13 zip](./builder-versions/1.13/audiom-exb-1.13.zip)<br>**[1.12 zip](./builder-versions/1.12/audiom-exb-1.12.zip)** |

## 📦 Installing the Audiom Widget

### Obtaining an Audiom API Key

Before Audiom will work, you need an Audiom API key. [Contact the XR Navigation team if you need an API key.](https://xrnavigation.io/contact)

### 🌐 For ArcGIS Enterprise Users

You must register each custom widget in your portal. Portal administrator privileges are required to register a custom widget.

1. In a browser window, sign in to your ArcGIS Enterprise portal.
2. Click the **My Content** tab of the content page.
3. Click **Add Item** and choose *An application.*
4. Choose *Experience Builder widget,* and provide the URL to your manifest file.
5. Select the manifest file for your version of Experience Builder from the links in the section above.
	- For ArcGIS Enterprise v12.2 this will be Experience Builder 1.22. That package is not published yet. Do not register the 1.21 manifest on a 12.2 portal.
	- For ArcGIS Enterprise v12.1 this is [Experience Builder 1.20](./builder-versions/1.20/audiom/manifest.json).
	- For ArcGIS Enterprise v12.0 this is [Experience Builder 1.18](./builder-versions/1.18/audiom/manifest.json).
6. Click the *Title box.*
7. The title of the item automatically populates from the manifest file. Optionally, you can manually edit the title.
8. Add tags in the *Tags box.*
9. Click **Add Item.**
10. The custom widget is now available on the My Content tab of the content page as an Experience Builder widget type.

[These instructions on the official ESRI Website can be found here.](https://developers.arcgis.com/documentation/app-builders/low-code/arcgis-experience-builder/custom-widgets-in-arcgis-enterprise/)


### 🖥️ For ArcGIS Developer Edition Users

Download the zip for the same Experience Builder version you installed. A newer package can be listed and still fail to load. Unzipping the archive produces one folder named `audiom`. Copy that folder to `<ArcGIS Developer Edition>/client/your-extensions/widgets/`.

1. Download the zip from the table above.
2. Unzip it. Do not rename the folder inside the archive.
3. Copy that `audiom` folder to `<ArcGIS Developer Edition>/client/your-extensions/widgets/`. The installed path is `client/your-extensions/widgets/audiom`.
4. Keep the folder name `audiom`. Experience Builder compares that name to `name` in `manifest.json` and skips the widget when they differ. `Audiom` will not appear.
5. Restart the Experience Builder client. It regenerates `client/dist/widgets/widgets-info.json` at startup. Do not edit that file. `client/webpack/widgets-info.json` is only a placeholder.
6. In the builder, open **Insert**. Audiom is in the **Custom** group.

Experience Builder 1.21 installs with pnpm 11.9.0 and Node 24. `npm ci` is rejected. `npm start` still starts the client and server. Developer edition 1.20 and older still install with `npm ci`.

Experience Builder 1.21 is the developer edition after Enterprise 12.1. It is not the Enterprise 12.2 build. Enterprise 12.2 uses Experience Builder 1.22, which is not packaged yet.


## 🎧 Using the Audiom Widget

For detailed instructions on how to use the Audiom widget to easily make your own maps accessible, [please checkout our setup instructions.](./setup/)

## 🔧 Embedding Audiom Using the Embed Widget

For those using ArcGIS Online or those without the ability to use custom widgets, the built-in [Embed Widget](https://doc.arcgis.com/en/experience-builder/latest/configure-widgets/embed-widget.htm) can be used instead.

[Click here for an example of a map making use of the built-in embed widget.](./samples/embed/)

1. Follow the [Audiom Embedding Instructions](./embedding.md) to generate `<iframe>` embedding code for your desired Audiom map.
2. The embed code should look something like the following:

    ````html
    <iframe name="audiom" src="https://audiom-staging.herokuapp.com/embed/dynamic?apiKey=<your_api_key>&sources=census&census.type=esri&census.mapType=heatmap&census.name=Census&census.url=https://services.arcgis.com/P3ePLMYs2RVChkJx/ArcGIS/rest/services/ACS_Population_by_Race_and_Hispanic_Origin_Boundaries/FeatureServer/2&census.where=State=%27Hawaii%27&census.rules=/rules/census.json&center=-159.48414838102337,22.151119308677917&zoom=9.5" width="100%" height="100%" title="Hawaii Census" style="border: 0px;"></iframe>
    ````

3. Set the embed style to `Code` and paste the `<iframe>` code directly into the text box.
4. To ensure that your map has an accessible title, click the `A11Y` button in the bottom-right hand side of the experience builder and toggle on: `Enable accessibility settings for each widget`
5. Set an accessible title for the map in the widget settings under: `Accessibility settings->Accessible label`