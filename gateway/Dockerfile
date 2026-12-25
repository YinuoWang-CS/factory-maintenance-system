FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
COPY Gateway.csproj ./
RUN dotnet restore
COPY . .
RUN dotnet publish -c Release -o /app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /app .
# 待发送的数据放在数据卷里，容器重建也不会丢
RUN mkdir /spool && chown $APP_UID /spool
VOLUME /spool
ENV Gateway__SpoolFolder=/spool
USER $APP_UID
EXPOSE 9000 8080
ENTRYPOINT ["dotnet", "Gateway.dll"]
